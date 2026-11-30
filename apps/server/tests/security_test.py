"""End-to-end security checks for the API.

Runs against a server using a THROWAWAY database: it creates accounts, edits
rows directly and clears rate limits. See tests/README.md.
"""
import base64, datetime, hashlib, hmac, http.client, json, os, socket, struct, subprocess, sys, threading, time, zlib
from urllib.parse import urlparse

BASE = os.environ.get("TEST_BASE_URL", "http://127.0.0.1:3100")
DB = os.environ.get("TEST_DATABASE_URL", "postgresql://postgres@127.0.0.1:55432/civ_test")
if urlparse(DB).hostname not in ("127.0.0.1", "localhost") or urlparse(BASE).hostname not in ("127.0.0.1", "localhost"):
    sys.exit("Refusing to run: these tests only run against a local server and database.")
PSQL = [os.environ.get("PSQL", "psql"), "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-d", DB]
ACCESS_SECRET = os.environ.get("JWT_ACCESS_SECRET", "local-test-access-secret-0123456789abcdef")
RAZORPAY_SECRET = os.environ.get("RAZORPAY_KEY_SECRET", "local-razorpay-secret")
WEBHOOK_SECRET = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "local-webhook-secret")
PROXY_SECRET = os.environ.get("PROXY_SHARED_SECRET", "local-proxy-secret")
CLAM_PORT = int(os.environ.get("CLAMAV_PORT", "33100"))
RUN = str(int(time.time()))[-6:]
PASSWORD = "Str0ng!Passphrase"
results = []


def sql(statement):
    r = subprocess.run(PSQL + ["-c", statement], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr)
    return r.stdout.strip()


def call(method, path, token=None, body=None, headers=None, raw=None):
    h = dict(headers or {})
    data = raw
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    if token:
        h["Authorization"] = "Bearer " + token
    parsed = urlparse(BASE)
    conn_cls = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
    conn = conn_cls(parsed.hostname, parsed.port, timeout=30)
    full_path = parsed.path.rstrip("/") + path
    send_err = None
    try:
        try:
            conn.request(method, full_path, body=data, headers=h)
        except (BrokenPipeError, ConnectionResetError) as e:
            # Server may reply 413 and close the socket before a large body finishes sending.
            send_err = e
        try:
            r = conn.getresponse()
        except Exception:
            if send_err is not None:
                raise send_err
            raise
        status, payload, hdrs = r.status, r.read(), r.headers
    finally:
        conn.close()
    try:
        payload = json.loads(payload)
    except Exception:
        pass
    return status, payload, hdrs


def check(name, cond, detail=""):
    results.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {detail}"))


def otp(email, purpose, code="123456"):
    h = hashlib.sha256(code.encode()).hexdigest()
    sql(f"""INSERT INTO "OtpCode"(id,email,"codeHash",purpose,"expiresAt") VALUES
        (gen_random_uuid()::text,'{email}','{h}','{purpose}', now() at time zone 'utc' + interval '10 minutes')""")


def totp(secret, offset=0):
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", int(time.time() // 30) + offset), hashlib.sha1).digest()
    start = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[start:start + 4])[0] & 0x7fffffff) % 1000000:06d}"


def signup(name, admin=False):
    email = f"{name}{RUN}@example.test"
    otp(email, "REGISTRATION")
    s, b, _ = call("POST", "/auth/register", body={"email": email, "password": PASSWORD, "name": name, "code": "123456"})
    assert s == 201, (s, b)
    user = {"id": b["user"]["id"], "email": email, "token": b["accessToken"]}
    if admin:
        sql(f"""UPDATE "User" SET role='ADMIN' WHERE id='{user['id']}'""")
        s, setup, _ = call("POST", "/auth/mfa/setup", user["token"], {})
        assert s == 200, (s, setup)
        # Enrol with the previous step's code so the current one is still unused.
        s, done, _ = call("POST", "/auth/mfa/enable", user["token"], {"code": totp(setup["secret"], -1)})
        assert s == 200, (s, done)
        user.update(secret=setup["secret"], recovery=done["recoveryCodes"])
    return user


def buy(user, section="lms_full"):
    sql(f"""INSERT INTO "LmsAccess"(id,"userId",section) VALUES
      (gen_random_uuid()::text,'{user['id']}','{section}') ON CONFLICT DO NOTHING""")


sql('DELETE FROM "RateLimit"')
admin, alice, bob = signup("admin", True), signup("alice"), signup("bob")

print("--- admin panel")
admin_gets = ["/admin/stats", "/admin/users", f"/admin/users/{alice['id']}", f"/admin/users/{alice['id']}/history",
              "/admin/orders", "/admin/kits", "/admin/kit-modules", "/admin/materials", "/admin/courses", "/admin/packages",
              "/admin/certificates", "/admin/consultancy/bookings", "/admin/consultancy/consultants", "/admin/maintenance",
              "/admin/lms/settings", "/admin/lms/users", "/admin/lms/payments", "/admin/activity", "/admin/activity/summary",
              "/admin/posters", "/tools/admin/settings", "/tools/admin/subscribers", "/tools/admin/usage",
              "/tools/admin/analytics", "/logbook/admin/overview", "/logbook/notebook/admin/users?userIds=x",
              f"/logbook/notebook/admin/history?userId={alice['id']}"]
bad = []
for p in admin_gets:
    a, u, ad = call("GET", p)[0], call("GET", p, alice["token"])[0], call("GET", p, admin["token"])[0]
    if not (a == 401 and u == 403 and ad == 200):
        bad.append((p, a, u, ad))
check(f"{len(admin_gets)} admin reads: anonymous 401, user 403, admin 200", not bad, bad)
writes = [("PATCH", f"/admin/users/{alice['id']}", {"role": "ADMIN"}), ("DELETE", f"/admin/users/{bob['id']}", None),
          ("PUT", "/admin/posters/lms", {"title": "x"}), ("PUT", "/lms/settings", {"repoPrice": 0}),
          ("PUT", "/admin/lms/settings", {"repoPrice": 0}), ("POST", "/admin/lms/grant-access", {"userId": alice["id"], "section": "lms_full", "action": "GRANT"}),
          ("POST", "/admin/maintenance", {}), ("PATCH", "/tools/admin/settings", {"dailyFreeLimit": 999}),
          ("POST", "/media/upload", {}), ("POST", "/admin/reminders/send", {})]
bad = [(m, p, s) for m, p, bd in writes for s in [call(m, p, alice["token"], bd)[0]] if s != 403]
check("admin writes refused for a normal user", not bad, bad)
bad = [(m, p, s) for m, p, bd in writes for s in [call(m, p, None, bd)[0]] if s != 401]
check("admin writes refused for anonymous", not bad, bad)
import base64
hdr = base64.urlsafe_b64encode(b'{"alg":"none"}').rstrip(b"=").decode()
pl = base64.urlsafe_b64encode(json.dumps({"sub": admin["id"], "email": admin["email"]}).encode()).rstrip(b"=").decode()
check("unsigned (alg=none) admin token rejected", call("GET", "/admin/users", f"{hdr}.{pl}.")[0] == 401)
check("debug email endpoint removed", call("POST", "/debug/test-email", body={"to": "a@b.co"})[0] == 404)
s, b, _ = call("GET", "/admin/users", admin["token"])
check("user list never includes password hashes", s == 200 and "passwordHash" not in json.dumps(b))
_, _, h = call("GET", "/health")
check("security headers present", h.get("X-Content-Type-Options") == "nosniff" and h.get("Strict-Transport-Security"), dict(h))

print("--- sign-in hardening")
victim = signup("victim")
codes = [call("POST", "/auth/verify-otp", body={"email": victim["email"], "code": f"{i:06d}", "purpose": "LOGIN"})[0] for i in range(10)]
check("OTP guessing locks after 8 wrong codes", codes[:8] == [400] * 8 and codes[8:] == [429, 429], codes)
otp(victim["email"], "LOGIN")
check("locked address rejects even the right code", call("POST", "/auth/verify-otp", body={"email": victim["email"], "code": "123456"})[0] == 429)
v2 = signup("victimtwo")
codes = [call("POST", "/auth/login", body={"email": v2["email"], "password": "wrongpass1"})[0] for i in range(11)]
check("password guessing locks after 10 failures", codes[:10] == [401] * 10 and codes[10] == 429, codes)
a = call("POST", "/auth/send-otp", body={"email": f"new{RUN}@example.test"})[0]
b2 = call("POST", "/auth/send-otp", body={"email": f"new{RUN}@example.test"})[0]
check("OTP resend has a cooldown", a == 200 and b2 == 429, (a, b2))
check("invalid OTP purpose rejected", call("POST", "/auth/send-otp", body={"email": f"p{RUN}@example.test", "purpose": "ROOT"})[0] == 400)
check("javascript: avatar rejected", call("PATCH", "/auth/me", alice["token"], {"avatarUrl": "javascript:alert(1)"})[0] == 400)

print("--- checkout")
sql(f"""INSERT INTO "ResearchKit"(id,title,description,category,price,stock,published,"updatedAt") VALUES
  ('kit{RUN}','Test Kit','d','ANTI_CANCER',50000,10,true,now())""") if False else None
cols = sql("""SELECT column_name||':'||is_nullable||':'||coalesce(column_default,'-') FROM information_schema.columns WHERE table_name='ResearchKit'""")
s, b, _ = call("POST", "/payments/create-order", body={"docServiceTitle": "Grammar & Syntax Correction", "docQuantity": 10, "customerEmail": alice["email"]})
check("anonymous checkout cannot act on an existing account", s == 401, (s, b))
s, b, _ = call("POST", "/payments/create-order", alice["token"], {"docServiceTitle": "Free stuff", "customAmount": 1})
check("unknown document service rejected", s == 400, (s, b))
s, b, _ = call("POST", "/payments/create-order", alice["token"], {"docServiceTitle": "Grammar & Syntax Correction", "customAmount": 1})
check("client-chosen price without a quantity rejected", s == 400, (s, b))


def pay(pid, user, amount, extra_cols="", extra_vals=""):
    sql(f"""INSERT INTO "Payment"(id,"userId",amount,status,provider{extra_cols}) VALUES
      ('{pid}','{user['id']}',{amount},'PENDING','RAZORPAY'{extra_vals})""")


def sig(order, payment):
    return hmac.new(b"local-razorpay-secret", f"{order}|{payment}".encode(), hashlib.sha256).hexdigest()


pay(f"cheap{RUN}", alice, 100, ',"providerOrderId"', f",'order_cheap{RUN}'")
pay(f"dear{RUN}", alice, 999900, ',"providerOrderId"', f",'order_dear{RUN}'")
pay(f"noorder{RUN}", alice, 999900)
proof = {"razorpay_order_id": f"order_cheap{RUN}", "razorpay_payment_id": "pay_1", "razorpay_signature": sig(f"order_cheap{RUN}", "pay_1")}
for target in ("dear", "noorder"):
    s, b, _ = call("POST", "/payments/verify", alice["token"], {**proof, "paymentId": f"{target}{RUN}"})
    check(f"cheap payment proof cannot complete another order ({target})", s == 400, (s, b))
s, b, _ = call("POST", "/payments/verify", bob["token"], {**proof, "paymentId": f"cheap{RUN}"})
check("another user cannot verify my payment", s == 404, (s, b))
s, b, _ = call("POST", "/payments/verify", alice["token"], {**proof, "paymentId": f"cheap{RUN}"})
check("genuine verification still works", s == 200, (s, b))

print("--- kit cancellation")
sql(f"""INSERT INTO "ResearchKit"(id,title,category,assays,price,stock,"updatedAt") VALUES ('kit{RUN}','Test Kit','c','{{}}',50000,5,now())""")


def kit_order(oid, status="PROCESSING"):
    sql(f"""INSERT INTO "Payment"(id,"userId","kitId",quantity,amount,status,provider,"fulfillmentStatus","itemTitle","providerPaymentId") VALUES
      ('{oid}','{alice['id']}','kit{RUN}',2,100000,'COMPLETED','RAZORPAY','{status}','Test Kit','pay_k')""")


kit_order(f"o1{RUN}"); kit_order(f"o2{RUN}", "SHIPPED"); kit_order(f"o3{RUN}")
stock = lambda: int(sql(f"""SELECT stock FROM "ResearchKit" WHERE id='kit{RUN}'"""))
s, b, _ = call("GET", f"/payments/kits/o1{RUN}", alice["token"])
check("open order is marked cancellable", s == 200 and b["order"]["canCancel"] is True, (s, b))
check("another user cannot read my order", call("GET", f"/payments/kits/o1{RUN}", bob["token"])[0] == 404)
check("another user cannot cancel my order", call("POST", f"/payments/kits/o1{RUN}/cancel", bob["token"], {})[0] == 404 and stock() == 5)
s, b, _ = call("POST", f"/payments/kits/o1{RUN}/cancel", alice["token"], {"reason": "<img src=x onerror=1>"})
check("owner cancels; refund pending; stock restored", s == 200 and b["order"]["fulfillmentStatus"] == "CANCELLED" and b["order"]["refundStatus"] == "PENDING" and stock() == 7, (s, b, stock()))
check("cannot cancel twice (no double restock)", call("POST", f"/payments/kits/o1{RUN}/cancel", alice["token"], {})[0] == 409 and stock() == 7)
check("shipped order cannot be cancelled by customer", call("POST", f"/payments/kits/o2{RUN}/cancel", alice["token"], {})[0] == 409)
check("cancelled order cannot be revived by admin", call("PATCH", f"/admin/orders/o1{RUN}", admin["token"], {"status": "SHIPPED"})[0] == 409)
s, b, _ = call("PATCH", f"/admin/orders/o3{RUN}", admin["token"], {"status": "CANCELLED", "note": "out of stock"})
check("admin cancel restocks and flags refund", s == 200 and b["order"]["refundStatus"] == "PENDING" and b["order"]["cancelledBy"] == "ADMIN" and stock() == 9, (s, b))
check("normal user cannot mark refunded", call("POST", f"/admin/orders/o1{RUN}/refund", alice["token"], {})[0] == 403)
s, b, _ = call("POST", f"/admin/orders/o1{RUN}/refund", admin["token"], {"note": "rfnd_123"})
check("admin marks refund processed", s == 200 and b["order"]["refundStatus"] == "PROCESSED" and b["order"]["paymentStatus"] == "REFUNDED", (s, b))
check("refund cannot be recorded twice", call("POST", f"/admin/orders/o1{RUN}/refund", admin["token"], {})[0] == 409)

print("--- consultancy cancellation")
sql(f"""INSERT INTO "Consultant"(id,name,expertise,"durationMinutes","hourlyRate","updatedAt") VALUES ('con{RUN}','Dr Test','{{}}',60,200000,now())""")


def booking(bid, days, user=alice):
    day = (datetime.date.today() + datetime.timedelta(days=days)).isoformat()
    sql(f"""INSERT INTO "ConsultantSlot"(id,"consultantId",date,"startTime","endTime","isBooked","updatedAt") VALUES
      ('slot{bid}','con{RUN}','{day}','10:00','11:00',true,now())""")
    sql(f"""INSERT INTO "ConsultancyBooking"(id,"userId","consultantId","slotId",amount,"consultationType",status,date,"startTime","endTime","providerPaymentId","updatedAt") VALUES
      ('{bid}','{user['id']}','con{RUN}','slot{bid}',200000,'VIDEO','CONFIRMED','{day}','10:00','11:00','pay_c',now())""")


booking(f"b1{RUN}", 7); booking(f"b2{RUN}", 0); booking(f"b3{RUN}", 9)
booked = lambda b: sql(f"""SELECT "isBooked" FROM "ConsultantSlot" WHERE id='slot{b}'""")
s, b, _ = call("GET", "/consultancy/my-bookings", alice["token"])
flags = {x["id"]: x["canCancel"] for x in b["bookings"]}
check("only sessions >24h away are cancellable", s == 200 and flags[f"b1{RUN}"] and not flags[f"b2{RUN}"], flags)
check("another user cannot cancel my booking", call("POST", f"/consultancy/bookings/b1{RUN}/cancel", bob["token"], {})[0] == 404)
check("late cancellation refused", call("POST", f"/consultancy/bookings/b2{RUN}/cancel", alice["token"], {})[0] == 409)
s, b, _ = call("POST", f"/consultancy/bookings/b1{RUN}/cancel", alice["token"], {"reason": "clash"})
row = sql(f"""SELECT status||','||"refundStatus"||','||"cancelledBy" FROM "ConsultancyBooking" WHERE id='b1{RUN}'""")
check("owner cancels; slot freed; refund pending", s == 200 and row == "CANCELLED,PENDING,USER" and booked(f"b1{RUN}") == "f", (s, row))
s, b, _ = call("PATCH", f"/admin/consultancy/bookings/b3{RUN}", admin["token"], {"status": "CANCELLED"})
check("admin cancel frees the slot", s == 200 and booked(f"b3{RUN}") == "f", (s, b))
check("admin records consultation refund", call("POST", f"/admin/consultancy/bookings/b1{RUN}/refund", admin["token"], {})[0] == 200)
sql(f"""UPDATE "ConsultancyBooking" SET "providerOrderId"='order_mine{RUN}', status='PENDING' WHERE id='b2{RUN}'""")
s, b, _ = call("POST", "/consultancy/verify", alice["token"], {**proof, "bookingId": f"b2{RUN}"})
check("cheap payment proof cannot confirm a booking", s == 400, (s, b))

print("--- lab data isolation")
buy(alice)
buy(bob)
la = call("GET", "/logbook/labs", alice["token"])[1]["labs"][0]["id"]
lb = call("GET", "/logbook/labs", bob["token"])[1]["labs"][0]["id"]
inst = call("GET", f"/logbook/instruments?labId={la}", alice["token"])[1]["instruments"][0]["id"]
tomorrow = (datetime.date.today() + datetime.timedelta(days=1)).isoformat()
s, bk, _ = call("POST", f"/logbook/bookings?labId={la}", alice["token"], {"instrumentId": inst, "date": tomorrow, "startTime": "09:00", "endTime": "10:00", "remarks": "SECRET-ALICE"})
check("owner can book own instrument", s == 200, (s, bk))
bid = bk["booking"]["id"]
for label, path in [("bookings", f"/logbook/bookings?labId={lb}"), ("reports", f"/logbook/reports?labId={lb}"), ("activity", f"/logbook/activities?labId={lb}")]:
    s, b, _ = call("GET", path, bob["token"])
    check(f"{label} of another lab not visible", s == 200 and "SECRET-ALICE" not in json.dumps(b) and alice["email"] not in json.dumps(b) and la not in json.dumps(b), (s, str(b)[:300]))
check("cannot read another lab's instrument", call("GET", f"/logbook/instruments/{inst}?labId={lb}", bob["token"])[0] == 404)
check("cannot edit another lab's instrument", call("PATCH", f"/logbook/instruments/{inst}?labId={lb}", bob["token"], {"name": "hacked"})[0] == 404)
check("cannot archive another lab's instrument", call("DELETE", f"/logbook/instruments/{inst}?labId={lb}", bob["token"])[0] == 404)
check("cannot book another lab's instrument", call("POST", f"/logbook/bookings?labId={lb}", bob["token"], {"instrumentId": inst, "date": tomorrow, "startTime": "12:00", "endTime": "13:00"})[0] == 404)
check("cannot cancel another lab's booking", call("DELETE", f"/logbook/bookings/{bid}?labId={lb}", bob["token"])[0] == 404)
for suffix in ("plan", "team", "attendance/today", "attendance/history"):
    check(f"outsider refused: lab {suffix}", call("GET", f"/logbook/labs/{la}/{suffix}", bob["token"])[0] == 403)
check("outsider cannot check in to my lab", call("POST", f"/logbook/labs/{la}/attendance/check-in", bob["token"], {"status": "PRESENT_ON_SITE"})[0] == 403)
check("cannot name another lab by query", call("GET", f"/logbook/instruments?labId={la}", bob["token"])[0] == 403)

sql(f"""UPDATE "LabWorkspace" SET "planType"='TEAM_ADMIN_5', "maxSeats"=5 WHERE id='{la}'""")
s, inv, _ = call("POST", f"/logbook/labs/{la}/invites", alice["token"], {"email": bob["email"]})
check("owner can invite", s == 200, (s, inv))
carol = signup("carol")
buy(carol)
check("invite cannot be accepted by a different email", call("POST", "/logbook/invites/accept", carol["token"], {"token": inv["invite"]["token"]})[0] == 403)
check("invited user can accept", call("POST", "/logbook/invites/accept", bob["token"], {"token": inv["invite"]["token"]})[0] == 200)
check("once invited, member sees the lab's bookings", "SECRET-ALICE" in json.dumps(call("GET", f"/logbook/bookings?labId={la}", bob["token"])[1]))
call("POST", f"/logbook/labs/{la}/invites", alice["token"], {"email": f"dave{RUN}@example.test"})
s, team, _ = call("GET", f"/logbook/labs/{la}/team", bob["token"])
check("plain member cannot see invite tokens", s == 200 and team["pendingInvites"] == [], (s, team.get("pendingInvites")))
check("plain member cannot grant themselves rights", call("PATCH", f"/logbook/permissions/{bob['id']}?labId={la}", bob["token"], {"canManageInstruments": True})[0] == 403)

print("--- stock isolation")
check("owner opens stock", call("GET", f"/stock/lab/{la}/init", alice["token"])[0] == 200)
call("GET", f"/stock/lab/{lb}/init", carol["token"])
carol_lab = call("GET", "/logbook/labs", carol["token"])[1]["labs"][0]["id"]
call("GET", f"/stock/lab/{carol_lab}/init", carol["token"])
loc = call("GET", f"/stock/lab/{la}/locations/flat", alice["token"])[1]["locations"][0]["id"]
cat = call("GET", f"/stock/lab/{la}/categories", alice["token"])[1]["categories"][0]["id"]
tag = call("GET", f"/stock/lab/{la}/tags", alice["token"])[1]["tags"][0]["id"]
s, b, _ = call("POST", f"/stock/lab/{carol_lab}/items", carol["token"], {"name": "x", "pricePaise": 1, "locationId": loc})
check("cannot link another lab's location", s == 400, (s, b))
s, b, _ = call("POST", f"/stock/lab/{carol_lab}/items", carol["token"], {"name": "x", "pricePaise": 1, "tagIds": [tag]})
check("cannot link another lab's tag", s == 400, (s, b))
for kind, ident in (("locations", loc), ("categories", cat), ("tags", tag)):
    check(f"cannot delete another lab's {kind[:-1]}", call("DELETE", f"/stock/lab/{carol_lab}/{kind}/{ident}", carol["token"])[0] == 404)
check("outsider cannot read stock", call("GET", f"/stock/lab/{la}/items", carol["token"])[0] == 403)
s, si, _ = call("POST", f"/stock/lab/{la}/members/add-by-email", alice["token"], {"email": f"erin{RUN}@example.test"})
check("stock invite created with random token", s == 200 and len(si["invite"]["token"]) == 48, (s, si))
check("stock invite refuses a different email", call("POST", "/stock/invites/accept", carol["token"], {"token": si["invite"]["token"]})[0] == 403)

print("--- budgets and cryosearch")
s, bud, _ = call("POST", "/budgets", alice["token"], {"name": "Alice grant", "allocatedAmount": 10})
bud_id = bud["budget"]["id"]
check("another user cannot read my budget", call("GET", f"/budgets/{bud_id}", bob["token"])[0] == 403)

call("PUT", "/cryosearch/state", alice["token"], {"labs": [{"id": "lab-secret", "name": "SECRET-CRYO", "containers": []}]})
s, st, _ = call("GET", f"/cryosearch/state?targetUserId={alice['id']}", bob["token"])
check("cryosearch state is private to its owner", s == 200 and "SECRET-CRYO" not in json.dumps(st), (s, st))
s, b, _ = call("POST", "/lms/create-order", alice["token"], {"sections": ["bogus"]})
check("unknown LMS section cannot be bought", s == 400, (s, b))

print("--- tools quota under concurrency")
import concurrent.futures as cf
call("GET", "/tools/status", carol["token"])
body = {"mode": "mass", "targetMolarity": 1, "volume": 1, "molecularWeight": 100}
with cf.ThreadPoolExecutor(8) as ex:
    codes = list(ex.map(lambda _: call("POST", "/tools/calculate/molarity", carol["token"], body)[0], range(8)))
check("free daily limit holds under parallel requests", codes.count(200) == 1 and codes.count(429) == 7, codes)

print("--- monitoring")
call("POST", "/activity/page", alice["token"], {"path": "/tools/molarity", "visitorId": "visitor-alice-1"})
call("POST", "/activity/page", None, {"path": "/cyrosearch/invite/accept?token=SECRETTOKEN", "visitorId": "visitor-anon-1"})
call("POST", "/activity/page", None, {"path": "/x", "userId": admin["id"], "visitorId": "visitor-spoof-1"})
time.sleep(1)
s, ev, _ = call("GET", f"/admin/activity?userId={alice['id']}&pageSize=100", admin["token"])
actions = [e["action"] for e in ev["events"]]
check("monitoring records who did what", all(any(w in a for a in actions) for w in ("Viewed page", "Cancelled a kit order", "Created an account", "Cancelled a consultation")), actions)
dump = json.dumps(call("GET", "/admin/activity?pageSize=100", admin["token"])[1])
check("no tokens, passwords or query strings stored", "SECRETTOKEN" not in dump and PASSWORD not in dump, "leak")
check("page report cannot spoof another user", sql("""SELECT count(*) FROM "ActivityEvent" WHERE "visitorId"='visitor-spoof-1' AND "userId" IS NOT NULL""") == "0")
s, summ, _ = call("GET", "/admin/activity/summary", admin["token"])
check("summary lists online users", s == 200 and any(o["user"] and o["user"]["id"] == alice["id"] for o in summ["online"]), (s, str(summ)[:300]))

print("--- posters")
s, p, _ = call("GET", "/posters/lms")
check("public default poster", s == 200 and p["poster"]["steps"], (s, p))
s, p, _ = call("PUT", "/admin/posters/lms", admin["token"], {**p["poster"], "title": "Edited!", "ctaHref": "javascript:alert(1)", "backgroundColor": "red;}", "steps": [{"title": "Only step", "description": "d"}]})
check("admin edits poster; unsafe link and colour dropped", s == 200 and p["poster"]["title"] == "Edited!" and p["poster"]["ctaHref"] == "" and p["poster"]["backgroundColor"] == "#0f172a" and len(p["poster"]["steps"]) == 1, (s, p))
check("edit visible publicly", call("GET", "/posters/lms")[1]["poster"]["title"] == "Edited!")
s, p, _ = call("DELETE", "/admin/posters/lms", admin["token"])
check("reset restores default", s == 200 and p["poster"]["title"] != "Edited!", (s, p))

print("--- paid course content")
sql(f"""INSERT INTO "Course"(id,title,price,published,"updatedAt") VALUES ('crs{RUN}','Paid course',100000,true,now())""")
sql(f"""INSERT INTO "CourseModule"(id,"courseId",title,"contentType","contentJson","updatedAt") VALUES
  ('mod{RUN}','crs{RUN}','Lesson','TEXT','{{"body":"PAID-LESSON-TEXT"}}',now()),
  ('quiz{RUN}','crs{RUN}','Quiz','QUIZ','{{"questions":[{{"id":"q1","text":"PAID-QUESTION","options":["a","b"],"correctIndex":0}}]}}',now())""")
s, b, _ = call("GET", f"/courses/crs{RUN}")
check("public course page lists lessons without their content", s == 200 and len(b["course"]["modules"]) == 2 and "PAID-" not in json.dumps(b), (s, b))
sql(f"""INSERT INTO "Enrollment"(id,"userId","courseId","expiresAt") VALUES ('enr{RUN}','{alice['id']}','crs{RUN}', now() + interval '30 days')""")
s, b, _ = call("GET", f"/courses/my/crs{RUN}", alice["token"])
check("enrolled learner still receives lesson text", s == 200 and "PAID-LESSON-TEXT" in json.dumps(b) and "correctIndex" not in json.dumps(b), (s, b))
check("others cannot open the course", call("GET", f"/courses/my/crs{RUN}", bob["token"])[0] == 403)
s, b, _ = call("POST", f"/courses/my/crs{RUN}/modules/quiz{RUN}/quiz", alice["token"], {"answers": {}})
check("empty quiz submission does not pass", s == 200 and b["passed"] is False, (s, b))

print("--- account deletion removes activity")
call("DELETE", "/auth/me", carol["token"])
time.sleep(0.5)
check("deleted user's activity is gone", sql(f"""SELECT count(*) FROM "ActivityEvent" WHERE "userId"='{carol['id']}'""") == "0")

def raw_login(email, password, headers=None):
    return call("POST", "/auth/login", body={"email": email, "password": password}, headers=headers)


def cookies_of(headers):
    jar = {}
    for line in headers.get_all("Set-Cookie") or []:
        name, _, value = line.split(";")[0].partition("=")
        jar[name] = value
    return jar


def cookie_header(jar):
    return "; ".join(f"{k}={v}" for k, v in jar.items())


def age_rate_limits():
    sql('DELETE FROM "RateLimit"')


age_rate_limits()

print("--- sessions")
sam = signup("sam")
s, one, _ = raw_login(sam["email"], PASSWORD)
s2, two, _ = raw_login(sam["email"], PASSWORD)
check("two devices signed in", s == 200 and s2 == 200)
s, listing, _ = call("GET", "/auth/sessions", one["accessToken"])
check("devices are listed", s == 200 and len(listing["sessions"]) >= 3 and sum(x["current"] for x in listing["sessions"]) == 1, listing)
other = [x for x in listing["sessions"] if not x["current"]][0]["id"]
check("another user cannot sign out my device", call("DELETE", f"/auth/sessions/{other}", bob["token"])[0] == 404)
call("POST", "/auth/sessions/revoke-all", one["accessToken"], {"keepCurrent": True})
check("signing out other devices works immediately", call("GET", "/auth/me", two["accessToken"])[0] == 401 and call("GET", "/auth/me", one["accessToken"])[0] == 200)
call("POST", "/auth/logout", one["accessToken"], {})
check("access token stops working at sign-out", call("GET", "/auth/me", one["accessToken"])[0] == 401)

head = lambda d: base64.urlsafe_b64encode(json.dumps(d, separators=(",", ":")).encode()).rstrip(b"=").decode()
unsigned = head({"alg": "HS256"}) + "." + head({"sub": sam["id"], "email": sam["email"], "exp": int(time.time()) + 600})
legacy = unsigned + "." + base64.urlsafe_b64encode(hmac.new(ACCESS_SECRET.encode(), unsigned.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
check("token without a session is refused", call("GET", "/auth/me", legacy)[0] == 401)

s, login, h = raw_login(sam["email"], PASSWORD)
jar = cookies_of(h)
first_refresh = jar["refresh_token"]
s, body, h = call("POST", "/auth/refresh", body={"refreshToken": first_refresh})
check("refresh renews the session", s == 200 and body.get("accessToken"), (s, body))
newer = body["accessToken"]
sql(f"""UPDATE "RefreshToken" SET "usedAt" = "usedAt" - interval '1 minute' WHERE "userId"='{sam['id']}' AND "usedAt" IS NOT NULL""")
check("replayed refresh token is refused", call("POST", "/auth/refresh", body={"refreshToken": first_refresh})[0] == 401)
check("replay ends the whole session", call("GET", "/auth/me", newer)[0] == 401)

print("--- browser sign-in and CSRF")
web = {"x-browser-client": "web"}
s, body, h = raw_login(sam["email"], PASSWORD, web)
jar = cookies_of(h)
check("browser gets cookies but no readable token", s == 200 and "accessToken" not in body and "refreshToken" not in body and {"access_token", "refresh_token", "csrf_token"} <= set(jar), (body, list(jar)))
flags = " | ".join(h.get_all("Set-Cookie"))
csrf_line = [l for l in h.get_all("Set-Cookie") if l.startswith("csrf_token")][0]
check("cookie flags: tokens HttpOnly, CSRF readable, SameSite", flags.count("HttpOnly") == 2 and "HttpOnly" not in csrf_line and flags.count("SameSite=Lax") == 3, flags)
ck = {**web, "Cookie": cookie_header(jar)}
check("cookie read works", call("GET", "/auth/me", headers=ck)[0] == 200)
s, b, _ = call("PATCH", "/auth/me", body={"name": "x"}, headers=ck)
check("cookie change without CSRF token refused", s == 403 and b.get("code") == "CSRF", (s, b))
check("wrong CSRF token refused", call("PATCH", "/auth/me", body={"name": "x"}, headers={**ck, "x-csrf-token": "nope"})[0] == 403)
check("cross-site style request (Origin) refused", call("PATCH", "/auth/me", body={"name": "x"}, headers={"Cookie": cookie_header(jar), "Origin": "https://evil.example"})[0] == 403)
check("correct CSRF token accepted", call("PATCH", "/auth/me", body={"name": "Sam"}, headers={**ck, "x-csrf-token": jar["csrf_token"]})[0] == 200)
s, body, _ = call("POST", "/auth/refresh", body={}, headers=ck)
check("browser refresh returns no token", s == 200 and "accessToken" not in body, body)

print("--- administrator two-factor")
age_rate_limits()
newadmin = signup("fresh")
sql(f"""UPDATE "User" SET role='ADMIN' WHERE id='{newadmin['id']}'""")
s, b, _ = call("GET", "/admin/users", newadmin["token"])
check("admin without two-factor is blocked", s == 403 and b.get("code") == "MFA_SETUP_REQUIRED", (s, b))
check("unverified admin gets no elevated rights elsewhere", call("GET", "/logbook/admin/overview", newadmin["token"])[0] == 403 and call("GET", "/lms/access", newadmin["token"])[1]["isAdmin"] is False)
sql(f"""UPDATE "Session" SET "createdAt" = "createdAt" - interval '1 hour' WHERE "userId"='{newadmin['id']}'""")
s, b, _ = call("POST", "/auth/mfa/setup", newadmin["token"], {})
check("old sessions cannot enrol a second factor", s == 403 and b.get("code") == "REAUTH_REQUIRED", (s, b))
check("normal user cannot enrol", call("POST", "/auth/mfa/setup", bob["token"], {})[0] == 403)
stored = sql(f"""SELECT "totpSecret" FROM "User" WHERE id='{admin['id']}'""")
check("two-factor secret is encrypted at rest", stored and admin["secret"] not in stored)
check("recovery codes are stored hashed", admin["recovery"][0] not in sql(f"""SELECT array_to_string("recoveryCodes", ',') FROM "User" WHERE id='{admin['id']}'"""))
s, fresh_login, _ = raw_login(admin["email"], PASSWORD)
tok = fresh_login["accessToken"]
s, b, _ = call("GET", "/admin/users", tok)
check("each new sign-in needs the code again", s == 403 and b.get("code") == "MFA_REQUIRED", (s, b))
code = totp(admin["secret"])
s = call("POST", "/auth/mfa/verify", tok, {"code": code})[0]
check("correct code unlocks the admin area", s == 200 and call("GET", "/admin/users", tok)[0] == 200, s)
s, again, _ = raw_login(admin["email"], PASSWORD)
check("a used code cannot be replayed", call("POST", "/auth/mfa/verify", again["accessToken"], {"code": code})[0] == 400)
check("recovery code works once", call("POST", "/auth/mfa/verify", again["accessToken"], {"code": admin["recovery"][0]})[0] == 200)
s, third, _ = raw_login(admin["email"], PASSWORD)
check("recovery code cannot be reused", call("POST", "/auth/mfa/verify", third["accessToken"], {"code": admin["recovery"][0]})[0] == 400)
age_rate_limits()
codes = [call("POST", "/auth/mfa/verify", third["accessToken"], {"code": "000000"})[0] for _ in range(6)]
check("two-factor guessing locks", codes == [400] * 5 + [429], codes)
check("admin cannot reset their own second factor", call("POST", f"/admin/users/{admin['id']}/mfa/reset", admin["token"], {})[0] == 400)
second = signup("second", True)
check("another admin can reset it", call("POST", f"/admin/users/{second['id']}/mfa/reset", admin["token"], {})[0] == 200 and call("GET", "/auth/me", second["token"])[0] == 401)

print("--- upload token")
s, b, _ = call("POST", "/auth/upload-token", admin["token"], {})
upload = b.get("token", "")
check("verified admin gets an upload token", s == 200 and upload, (s, b))
check("normal user cannot get one", call("POST", "/auth/upload-token", bob["token"], {})[0] == 403)
check("upload token cannot read admin data", call("GET", "/admin/users", upload)[0] == 401 and call("GET", "/auth/me", upload)[0] == 401)
check("upload token cannot change other things", call("PATCH", f"/admin/users/{bob['id']}", upload, {"role": "ADMIN"})[0] == 401)
check("upload token reaches the upload route", call("POST", "/admin/courses/none/video-upload-signature", upload, {})[0] == 404)

print("--- passwords and account privacy")
age_rate_limits()
pat = signup("pat")
for label, weak in [("short", "Ab1!"), ("common", "password123"), ("letters only", "abcdefghijkl"), ("contains email", f"pat{RUN}!!zz")]:
    otp(f"w{RUN}@example.test", "REGISTRATION")
    check(f"weak password refused: {label}", call("POST", "/auth/register", body={"email": f"pat{RUN}@example.test", "password": weak, "code": "123456"})[0] == 400)
a = raw_login(pat["email"], "Wrong!Password1")[1]
b_ = raw_login(f"nobody{RUN}@example.test", "Wrong!Password1")[1]
sql(f"""INSERT INTO "User"(id,email,"googleId","updatedAt") VALUES ('g{RUN}','g{RUN}@example.test','gid{RUN}',now())""")
c_ = raw_login(f"g{RUN}@example.test", "Wrong!Password1")[1]
check("sign-in errors do not reveal which emails exist", a == b_ == c_, (a, b_, c_))
s1, r1, _ = call("POST", "/auth/send-otp", body={"email": pat["email"], "purpose": "REGISTRATION"})
s2, r2, _ = call("POST", "/auth/send-otp", body={"email": f"unseen{RUN}@example.test", "purpose": "REGISTRATION"})
check("registration code request looks the same for both", s1 == s2 == 200 and r1 == r2, (r1, r2))
check("existing email with a wrong code is not revealed", call("POST", "/auth/register", body={"email": pat["email"], "password": PASSWORD, "code": "000001"})[0] == 400)
s1, r1, _ = call("POST", "/auth/password/request", body={"email": f"g{RUN}@example.test"})
s2, r2, _ = call("POST", "/auth/password/request", body={"email": f"missing{RUN}@example.test"})
check("reset request looks the same for both", s1 == s2 == 200 and r1 == r2, (r1, r2))
otp(pat["email"], "PASSWORD_RESET", "654321")
check("reset code cannot be used to sign in", call("POST", "/auth/verify-otp", body={"email": pat["email"], "code": "654321", "purpose": "PASSWORD_RESET"})[0] == 400)
check("wrong reset code refused", call("POST", "/auth/password/reset", body={"email": pat["email"], "code": "111111", "password": "N3w!Passphrase"})[0] == 400)
s = call("POST", "/auth/password/reset", body={"email": pat["email"], "code": "654321", "password": "N3w!Passphrase"})[0]
check("password reset works and signs devices out", s == 200 and call("GET", "/auth/me", pat["token"])[0] == 401, s)
check("old password refused, new accepted", raw_login(pat["email"], PASSWORD)[0] == 401 and raw_login(pat["email"], "N3w!Passphrase")[0] == 200)
check("reset code is single use", call("POST", "/auth/password/reset", body={"email": pat["email"], "code": "654321", "password": "An0ther!Passphrase"})[0] == 400)

print("--- rate limits and visitor address")
age_rate_limits()
victim = signup("ratev")
via = lambda ip, secret=PROXY_SECRET: {"x-proxy-secret": secret, "x-client-ip": ip}
for _ in range(10):
    raw_login(victim["email"], "Wrong!Password1", via("203.0.113.5"))
check("attacker's address is locked", raw_login(victim["email"], PASSWORD, via("203.0.113.5"))[0] == 429)
check("owner on another address can still sign in", raw_login(victim["email"], PASSWORD, via("198.51.100.7"))[0] == 200)
check("counters are stored in the database", int(sql('SELECT count(*) FROM "RateLimit"')) > 0)
check("stored keys contain no email addresses", "@" not in sql('SELECT string_agg(key, \',\') FROM "RateLimit"'))
time.sleep(0.5)
check("trusted proxy address is recorded", "203.0.113.5" in sql(f"""SELECT coalesce(string_agg(ip, ','),'') FROM "SecurityEvent" WHERE email='{victim['email']}'"""))
call("GET", "/auth/me", headers=via("192.0.2.99", "wrong"))
raw_login(victim["email"], PASSWORD, via("192.0.2.99", "wrong"))
time.sleep(0.5)
check("an unproven client address is ignored", sql("""SELECT count(*) FROM "Session" WHERE ip='192.0.2.99'""") == "0")

print("--- request sizes")
big = b'{"email":"a@b.co","password":"' + b"x" * (2 * 1024 * 1024) + b'"}'
check("oversized request refused", call("POST", "/auth/login", raw=big, headers={"Content-Type": "application/json"})[0] == 413)
check("large admin allowance not given to others", call("POST", "/admin/materials", bob["token"], raw=b"x" * (3 * 1024 * 1024), headers={"Content-Type": "multipart/form-data; boundary=z"})[0] == 413)

print("--- uploads")


def fake_clamd():
    server = socket.socket()
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", CLAM_PORT))
    server.listen()

    def handle(conn):
        data = b""
        while not data.endswith(b"\0\0\0\0"):
            chunk = conn.recv(65536)
            if not chunk:
                break
            data += chunk
        conn.sendall(b"stream: Test-Signature FOUND\0" if b"PRETEND-VIRUS" in data else b"stream: OK\0")
        conn.close()

    def loop():
        while True:
            conn, _ = server.accept()
            threading.Thread(target=handle, args=(conn,), daemon=True).start()

    threading.Thread(target=loop, daemon=True).start()


fake_clamd()


def make_pdf(pages=3, extra=b""):
    """A PDF whose pages share one image list, as scanned documents often do."""
    objects = []

    def add(body):
        objects.append(body)
        return len(objects)

    catalog = add(b"")
    tree = add(b"")
    images = []
    for i in range(pages):
        pixel = f"IMAGE-OF-PAGE-{i + 1}".encode().ljust(24, b".")
        images.append(add(b"<< /Type /XObject /Subtype /Image /Width 8 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length 24 >>\nstream\n" + pixel + b"\nendstream"))
    shared = add(b"<< /XObject << " + b" ".join(f"/Im{i} {n} 0 R".encode() for i, n in enumerate(images)) + b" >> >>")
    page_ids = []
    for i in range(pages):
        content = f"% TEXT-OF-PAGE-{i + 1}\nq 100 0 0 100 0 0 cm /Im{i} Do Q".encode()
        stream = add(b"<< /Length %d >>\nstream\n" % len(content) + content + b"\nendstream")
        page_ids.append(add(f"<< /Type /Page /Parent {tree} 0 R /MediaBox [0 0 200 200] /Resources {shared} 0 R /Contents {stream} 0 R >>".encode()))
    # A link on page 1 pointing at page 2 must not drag page 2 into the preview.
    link = add(f"<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /Dest [{page_ids[-1]} 0 R /Fit] >>".encode())
    objects[page_ids[0] - 1] = objects[page_ids[0] - 1].replace(b"/MediaBox", f"/Annots [{link} 0 R] /MediaBox".encode())
    objects[catalog - 1] = f"<< /Type /Catalog /Pages {tree} 0 R >>".encode()
    objects[tree - 1] = f"<< /Type /Pages /Count {pages} /Kids [{' '.join(f'{n} 0 R' for n in page_ids)}] >>".encode()
    out = b"%PDF-1.5\n"
    offsets = []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    return out + f"trailer\n<< /Size {len(objects) + 1} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode() + extra


def readable(pdf):
    """The file plus every compressed stream expanded."""
    text, position = pdf, 0
    while True:
        start = pdf.find(b"stream", position)
        if start < 0:
            return text
        end = pdf.find(b"endstream", start + 6)
        if end < 0:
            return text
        data = pdf[start + 6:end].lstrip(b"\r\n")
        try:
            text += zlib.decompressobj().decompress(data)
        except zlib.error:
            pass
        position = end + 9


def upload_material(name, mime, data, token, price=50000):
    boundary = "----civ"
    parts = b""
    for field, value in (("title", f"Material {name}"), ("price", str(price))):
        parts += f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n{value}\r\n'.encode()
    parts += f'--{boundary}\r\nContent-Disposition: form-data; name="files"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n'.encode() + data + f"\r\n--{boundary}--\r\n".encode()
    return call("POST", "/admin/materials", token, raw=parts, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})


s, b, _ = upload_material("page.pdf", "application/pdf", b"<html><script>alert(1)</script></html>", admin["token"])
check("HTML disguised as PDF refused", s == 415, (s, b))
s, b, _ = upload_material("js.pdf", "application/pdf", make_pdf(1, b"\n<< /S /JavaScript /JS (app.alert(1)) >>"), admin["token"])
check("PDF with a script refused", s == 415, (s, b))
s, b, _ = upload_material("bad.pdf", "application/pdf", make_pdf(1, b"\nPRETEND-VIRUS"), admin["token"])
check("infected file refused by the virus scanner", s == 422, (s, b))
s, b, _ = upload_material("paid.pdf", "application/pdf", make_pdf(3), admin["token"])
check("clean PDF accepted", s == 201, (s, b))

if s == 201:
    material, file_id = b["material"]["id"], b["material"]["files"][0]["id"]
    sql(f"""UPDATE "StudyMaterialFile" SET price=50000 WHERE id='{file_id}'""")
    path = f"/materials/{material}/files/{file_id}"
    print("--- paid files")
    for who, token in (("anonymous", None), ("non-buyer", bob["token"])):
        s, body, h = call("GET", path + "/view", token)
        text = readable(body) if isinstance(body, bytes) else b""
        check(f"{who} preview holds page 1 only", s == 200 and h.get("X-Preview-Only") == "true" and b"IMAGE-OF-PAGE-1" in text
              and not any(m in text for m in (b"IMAGE-OF-PAGE-2", b"IMAGE-OF-PAGE-3", b"TEXT-OF-PAGE-2", b"TEXT-OF-PAGE-3")), (s, text[:200]))
        check(f"{who} cannot download", call("GET", path + "/download", token)[0] == 403)
    s, body, h = call("GET", path + "/view", admin["token"])
    check("admin sees the whole file", s == 200 and b"IMAGE-OF-PAGE-3" in readable(body) and h.get("X-Preview-Only") == "false")
    sql(f"""INSERT INTO "ResourceAccess"(id,"userId",scope,"fileId") VALUES ('ra{RUN}','{bob['id']}','FILE','{file_id}')""")
    s, body, _ = call("GET", path + "/view", bob["token"])
    check("buyer sees the whole file", s == 200 and b"IMAGE-OF-PAGE-3" in readable(body))
    call("DELETE", f"/admin/materials/{material}", admin["token"])

print("--- paid modules")
age_rate_limits()
owner, member = signup("owner"), signup("member")
lab = call("GET", "/logbook/labs", owner["token"])[1]["labs"][0]["id"]
sql(f"""INSERT INTO "LabMember"(id,"labId","userId",role,"updatedAt") VALUES ('lm{RUN}','{lab}','{member['id']}','MEMBER',now())""")
for label, path in (("budget", "/budgets"), ("stock", f"/stock/lab/{lab}/items"), ("logbook", f"/logbook/instruments?labId={lab}")):
    check(f"unpaid owner refused: {label}", call("GET", path, owner["token"])[0] == 403)
check("lab and team management stay available", call("GET", f"/logbook/labs/{lab}/team", owner["token"])[0] == 200)
s, b, _ = call("PATCH", f"/logbook/labs/{lab}/plan", owner["token"], {"planType": "TEAM_ADMIN_5", "enabledModules": ["STOCK", "LOGBOOK"]})
check("changing the plan does not unlock modules", call("GET", f"/stock/lab/{lab}/items", owner["token"])[0] == 403)
buy(owner, "lms_stock")
check("buying stock unlocks stock only", call("GET", f"/stock/lab/{lab}/items", owner["token"])[0] == 200 and call("GET", f"/logbook/instruments?labId={lab}", owner["token"])[0] == 403)
check("owner's purchase covers an invited member", call("GET", f"/stock/lab/{lab}/items", member["token"])[0] == 200)
s, access, _ = call("GET", "/lms/access", member["token"])
check("member's screen shows the shared module", "lms_stock" in access["sections"] and "lms_budget" not in access["sections"], access)
check("shared module does not include personal budgets", call("GET", "/budgets", member["token"])[0] == 403)
check("outsider gains nothing", call("GET", f"/stock/lab/{lab}/items", victim["token"])[0] == 403)
sql(f"""UPDATE "LmsAccess" SET "expiresAt" = now() - interval '1 day' WHERE "userId"='{owner['id']}'""")
check("expired purchase stops working", call("GET", f"/stock/lab/{lab}/items", member["token"])[0] == 403)

print("--- payment notifications")
age_rate_limits()


def webhook(event, secret=WEBHOOK_SECRET):
    raw = json.dumps(event).encode()
    signature = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return call("POST", "/webhooks/razorpay", raw=raw, headers={"Content-Type": "application/json", "x-razorpay-signature": signature})


sql(f"""INSERT INTO "Course"(id,title,price,published,"updatedAt") VALUES ('wc{RUN}','Hooked course',100000,true,now())""")
buyer = signup("buyer")
pay(f"wh{RUN}", buyer, 100000, ',"providerOrderId","courseId"', f",'order_wh{RUN}','wc{RUN}'")


def captured(amount, order=f"order_wh{RUN}"):
    return {"event": "payment.captured", "payload": {"payment": {"entity": {"id": f"pay_wh{RUN}", "order_id": order, "amount": amount, "status": "captured"}}}}


status = lambda: sql(f"""SELECT status FROM "Payment" WHERE id='wh{RUN}'""")
check("unsigned notification refused", webhook(captured(100000), "wrong")[0] == 401 and status() == "PENDING")
s, b, _ = webhook(captured(100))
check("underpayment does not complete the order", b.get("result") == "amount_mismatch" and status() == "PENDING", b)
s, b, _ = webhook(captured(100000))
check("captured payment completes and enrols", b.get("result") == "completed" and status() == "COMPLETED" and call("GET", f"/courses/my/wc{RUN}", buyer["token"])[0] == 200, b)
check("repeat notification changes nothing", webhook(captured(100000))[1].get("result") == "already")
refund = lambda amount: {"event": "refund.processed", "payload": {"refund": {"entity": {"payment_id": f"pay_wh{RUN}", "amount": amount}}}}
check("partial refund keeps access", webhook(refund(500))[1].get("result") == "partial_refund" and status() == "COMPLETED")
s, b, _ = webhook(refund(100000))
check("full refund is recorded and access withdrawn", b.get("result") == "refunded" and status() == "REFUNDED" and call("GET", f"/courses/my/wc{RUN}", buyer["token"])[0] == 403, b)
check("checkout requires an account", call("POST", "/payments/create-order", body={"courseId": f"wc{RUN}", "customerEmail": f"guest{RUN}@example.test"})[0] == 401)

print("--- audit trail and alerts")
target = signup("target")
call("PATCH", f"/admin/users/{target['id']}", admin["token"], {"role": "ADMIN"})
time.sleep(0.8)
s, audit, _ = call("GET", f"/admin/security/audit?search={target['id']}", admin["token"])
entry = next((e for e in audit.get("entries", []) if e["targetType"] == "User" and e["action"] == "update" and (e["after"] or {}).get("role") == "ADMIN"), None)
check("role change is audited with before and after", s == 200 and entry and entry["before"]["role"] == "USER" and entry["actorEmail"] == admin["email"], audit)
check("audit trail holds no secrets", "$2b$" not in json.dumps(audit) and (entry or {}).get("before", {}).get("passwordHash") == "[hidden]", entry)
check("granting admin ends old sessions", call("GET", "/auth/me", target["token"])[0] == 401)
s, alerts, _ = call("GET", "/admin/security/events?open=true", admin["token"])
types = {e["type"] for e in alerts.get("events", [])}
check("serious events raise alerts", s == 200 and "ADMIN_GRANTED" in types, types)
all_types = sql('SELECT string_agg(DISTINCT type, \',\') FROM "SecurityEvent"')
for kind in ("LOGIN_LOCKOUT", "MFA_LOCKOUT", "REFRESH_TOKEN_REUSE", "ADMIN_ACCESS_DENIED", "WEBHOOK_BAD_SIGNATURE", "MALWARE_UPLOAD", "CSRF_REJECTED", "CODE_GUESSING"):
    check(f"alert recorded: {kind}", kind in all_types, all_types)
doomed = signup("doomed")
s, b, _ = call("DELETE", f"/admin/users/{doomed['id']}", admin["token"])
time.sleep(0.8)
rows = sql(f"""SELECT count(*) FROM "AuditLog" WHERE "targetId"='{doomed['id']}' AND action='delete'""")
check("admin deleting a user works and is audited", s == 200 and rows == "1" and sql(f"""SELECT count(*) FROM "User" WHERE id='{doomed['id']}'""") == "0", (s, b, rows))
alert = alerts["events"][0]["id"]
check("alert can be marked reviewed", call("POST", f"/admin/security/events/{alert}/acknowledge", admin["token"], {})[0] == 200)
check("normal user cannot read alerts or audit", call("GET", "/admin/security/events", bob["token"])[0] == 403 and call("GET", "/admin/security/audit", bob["token"])[0] == 403)

print("--- learning and tools")
age_rate_limits()
learner = signup("learner")
sql(f"""INSERT INTO "Course"(id,title,price,published,"updatedAt") VALUES ('vc{RUN}','Video course',0,true,now())""")
sql(f"""INSERT INTO "CourseModule"(id,"courseId",title,"contentType","durationMinutes","updatedAt") VALUES ('vid{RUN}','vc{RUN}','V','VIDEO',10,now())""")
sql(f"""INSERT INTO "CourseModule"(id,"courseId",title,"contentType","contentJson","updatedAt") VALUES
  ('vq{RUN}','vc{RUN}','Q','QUIZ','{{"questions":[{{"id":"q1","text":"t","options":["a","b"],"correctIndex":0}}]}}',now())""")
sql(f"""INSERT INTO "Enrollment"(id,"userId","courseId","expiresAt") VALUES ('ve{RUN}','{learner['id']}','vc{RUN}', now() + interval '30 days')""")
s, b, _ = call("POST", f"/courses/my/vc{RUN}/modules/vid{RUN}/progress", learner["token"], {"watchProgress": 1})
check("a video cannot be completed instantly", s == 200 and b["completed"] is False and b["watchProgress"] < 0.2, b)
sql(f"""UPDATE "ModuleProgress" SET "startedAt" = "startedAt" - interval '20 minutes' WHERE "userId"='{learner['id']}'""")
s, b, _ = call("POST", f"/courses/my/vc{RUN}/modules/vid{RUN}/progress", learner["token"], {"watchProgress": 1})
check("completes after enough real time", s == 200 and b["completed"] is True, b)
codes = [call("POST", f"/courses/my/vc{RUN}/modules/vq{RUN}/quiz", learner["token"], {"answers": {"q1": 1}})[0] for _ in range(6)]
check("quiz attempts are limited", codes == [200] * 5 + [429], codes)
curve = [{"concentration": c, "response": r} for c, r in [(0.01, 2), (0.1, 8), (1, 45), (10, 85), (100, 97)]]
s, b, _ = call("POST", "/tools/calculate/ic50", learner["token"], {"points": curve})
check("IC50 curve is fitted on the server", s == 200 and 0.5 < b["result"]["params"]["ic50"] < 3 and b["access"]["used"] == 1, (s, b))
check("IC50 respects the daily limit", call("POST", "/tools/calculate/ic50", learner["token"], {"points": curve})[0] == 429)
check("chatbot limit is shared", [call("POST", "/limits/chatbot")[0] for _ in range(16)][-2:] == [200, 429])

print("--- file paths")
attempts = ["..%2F..%2Fpackage.json", "..%2F..%2F.env", "%2E%2E%2F%2E%2E%2Fpackage.json", "..%5C..%5Cpackage.json", "..%2Fx.png"]
leaks = []
for base in ("/kits/images/", "/consultancy/images/"):
    for attempt in attempts:
        s, body, _ = call("GET", base + attempt, bob["token"])
        if s == 200:
            leaks.append((base, attempt))
check("image routes cannot read other files", not leaks, leaks)

print(f"\n{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
