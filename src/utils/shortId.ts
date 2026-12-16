export default function shortId(taken?: Set<number>): number {
  for (let attempt = 0; attempt < 50; attempt++) {
    const id = Math.floor(100000 + Math.random() * 900000);
    if (!taken || !taken.has(id)) {
      return id;
    }
  }

  for (let fallback = 100000; fallback <= 999999; fallback++) {
    if (!taken || !taken.has(fallback)) {
      return fallback;
    }
  }

  throw new Error("Exhausted available 6-digit client IDs");
}
