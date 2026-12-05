export async function getJSON(url, config) {
  const result = await fetch(url, config);
  if (!result.ok) {
    const body = await result.json().catch(() => ({}));
    throw new Error(body.error || "The library server could not complete the request.");
  }
  return result.json();
}
