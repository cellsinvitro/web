/** "jane.doe@example.org" -> "j***@example.org", for logs. */
export function maskEmail(email: string) {
  const [name = "", domain = ""] = email.split("@");
  return domain ? `${name.slice(0, 1)}***@${domain}` : "***";
}
