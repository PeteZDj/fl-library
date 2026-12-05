const shortDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

export const dateKey = date => date.toISOString().slice(0, 10);
export const parsedDay = key => new Date(`${key}T00:00:00Z`);

export function dayNumberParts(filename) {
  const text = String(filename || "");
  const found = text.match(/^\s*((?:19|20)\d{2})[ _-]+(\d{1,3})(?!\d|[._-]\d)(?=$|[ ._(-])/);
  if (!found) return null;
  const year = Number(found[1]);
  const ordinal = Number(found[2]);
  if (ordinal < 1 || ordinal > 366) return null;
  const date = new Date(Date.UTC(year, 0, ordinal));
  if (date.getUTCFullYear() !== year) return null;
  return { date: dateKey(date), code: `${year} ${String(ordinal).padStart(3, "0")}`,
    name: text.slice(found[0].length).replace(/^[\s_.-]+/, "").trim() };
}

export function dayNumberDate(filename) {
  return dayNumberParts(filename)?.date || "";
}

export function creativeDate(project, includeFileDate = false) {
  const coded = dayNumberDate(project.file) || dayNumberDate(project.name);
  if (coded || !includeFileDate) return coded;
  const modified = project.modified?.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(modified || "") ? modified : "";
}

export function dateText(key) {
  return shortDate.format(parsedDay(key));
}
