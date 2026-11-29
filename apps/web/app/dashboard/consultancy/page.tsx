"use client";

import Link from "next/link";
import PageLoadingScreen from "@/components/PageLoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { useEffect, useState } from "react";
import CancelDialog from "@/components/CancelDialog";
import ServicePoster from "@/components/posters/ServicePoster";
import {
  cancelMyConsultation,
  fetchConsultancyConsultants,
  fetchMyConsultancyBookings,
  type ConsultancyConsultant,
  type ConsultancyBooking,
} from "@/lib/api";

function formatDate(dateStr: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(dateStr));
}

export default function DashboardConsultancyPage() {
  const [consultants, setConsultants] = useState<ConsultancyConsultant[]>([]);
  const [bookings, setBookings] = useState<ConsultancyBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<ConsultancyBooking | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [consultantData, bookingData] = await Promise.all([
          fetchConsultancyConsultants(),
          fetchMyConsultancyBookings(),
        ]);
        setConsultants(consultantData);
        setBookings(bookingData);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load consultancy data");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, []);

  if (loading) {
    return <PageLoadingScreen sublabel="Loading consultancy..." />;
  }

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <ServicePoster posterKey="consultancy" className="mb-8" />

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-950">Consultancy</p>
            <h1 className="mt-2 text-3xl font-semibold text-slate-950">Connect with expert guidance</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-500">
              Browse specialist consultants, review availability, and secure a session with a researcher or scientific advisor.
            </p>
          </div>
        </div>

        {error ? <p className="mt-6 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

        <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {consultants.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-500 md:col-span-2 xl:col-span-3">
              No consultants are available right now.
            </div>
          ) : (
            consultants.map((consultant) => (
              <article key={consultant.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="h-40 overflow-hidden bg-slate-100">
                  {consultant.photoUrl ? (
                    <img src={consultant.photoUrl} alt={consultant.name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-slate-900 text-xl font-semibold text-white">
                      {consultant.name
                        .split(" ")
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase() ?? "")
                        .join("")}
                    </div>
                  )}
                </div>
                <div className="space-y-4 p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-lg font-semibold text-slate-950">{consultant.name}</h2>
                      <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-medium uppercase tracking-[0.15em] text-emerald-700">
                        {consultant.available ? "Available" : "Offline"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{consultant.title || "Scientific Consultant"}</p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                    {consultant.expertise.slice(0, 3).map((item) => (
                      <span key={item} className="rounded-full bg-slate-100 px-2 py-1">
                        {item}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-sm text-slate-600">
                    <span>{consultant.experienceYears}+ years</span>
                    <span className="font-semibold text-slate-950">₹{(consultant.hourlyRate / 100).toLocaleString("en-IN")}/hr</span>
                  </div>

                  <div className="flex gap-3">
                    <Link
                      href={`/dashboard/consultancy/${consultant.id}`}
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-center text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      View profile
                    </Link>
                    <Link
                      href={`/dashboard/consultancy/${consultant.id}`}
                      className="flex-1 rounded-xl bg-slate-950 px-3 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                    >
                      Book now
                    </Link>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      </div>

      <div className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-slate-950">My bookings</h2>
            <p className="mt-1 text-sm text-slate-500">
              Track your sessions. You can cancel up to 24 hours before a session starts (
              <Link href="/refund-policy" className="font-semibold text-slate-700 underline">Refund Policy</Link>).
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-3">
          {bookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-500">
              You haven’t booked a consultancy session yet.
            </div>
          ) : (
            bookings.map((booking) => (
              <div key={booking.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium text-slate-950">{booking.consultant.name}</p>
                  <p className="text-sm text-slate-500">
                    {booking.consultationType} · {formatDate(booking.date)} · {booking.startTime} to {booking.endTime}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="rounded-full bg-slate-200 px-2.5 py-1 font-medium text-slate-700">{booking.status}</span>
                  <span className="text-slate-500">₹{(booking.amount / 100).toLocaleString("en-IN")}</span>
                  {booking.refundStatus === "PENDING" ? <span className="text-amber-700">Refund in progress</span> : null}
                  {booking.refundStatus === "PROCESSED" ? <span className="text-emerald-700">Refunded</span> : null}
                  {booking.canCancel ? (
                    <button type="button" onClick={() => setCancelling(booking)} className="rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50">
                      Cancel
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {cancelling ? (
        <CancelDialog
          title="Cancel this consultation?"
          message={`Your session with ${cancelling.consultant.name} on ${formatDate(cancelling.date)} at ${cancelling.startTime} will be cancelled and the fee refunded to your original payment method.`}
          confirmLabel="Cancel session"
          onConfirm={async (reason) => {
            await cancelMyConsultation(cancelling.id, reason);
            setBookings(await fetchMyConsultancyBookings());
          }}
          onClose={() => setCancelling(null)}
        />
      ) : null}
    </div>
  );
}
