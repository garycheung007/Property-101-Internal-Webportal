// Opens a drafted email in the staff member's own email program.

/** Windows and some email programs cut off links longer than about 2,000 characters. */
const MAX_LINK = 1800;

/** The address is left blank on purpose: staff choose who it goes to. */
export const mailLink = (subject: string, body: string): { href: string; tooLong: boolean } => {
  const start = `mailto:?subject=${encodeURIComponent(subject)}`;
  const full = `${start}&body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`;
  return full.length > MAX_LINK ? { href: start, tooLong: true } : { href: full, tooLong: false };
};
