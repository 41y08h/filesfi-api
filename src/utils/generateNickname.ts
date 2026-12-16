const ADJECTIVES = [
  "Amber",
  "Aqua",
  "Brisk",
  "Bright",
  "Calm",
  "Clear",
  "Cloud",
  "Cobalt",
  "Copper",
  "Coral",
  "Crisp",
  "Dawn",
  "Dusk",
  "Emerald",
  "Frost",
  "Golden",
  "Harbor",
  "Jade",
  "Lucky",
  "Maple",
  "Misty",
  "Noble",
  "Pixel",
  "Polar",
  "Prism",
  "Quiet",
  "River",
  "Ruby",
  "Silver",
  "Solar",
  "Spark",
  "Star",
  "Swift",
  "Terra",
  "Velvet",
  "Wild",
];

const NOUNS = [
  "Badger",
  "Bear",
  "Breeze",
  "Cedar",
  "Comet",
  "Condor",
  "Crane",
  "Dolphin",
  "Eagle",
  "Falcon",
  "Finch",
  "Fox",
  "Gale",
  "Hawk",
  "Heron",
  "Jay",
  "Koala",
  "Lark",
  "Lynx",
  "Otter",
  "Owl",
  "Panda",
  "Puffin",
  "Raven",
  "Robin",
  "Seal",
  "Sparrow",
  "Swan",
  "Tiger",
  "Wren",
  "Wolf",
  "Zephyr",
];

/**
 * Generates a memorable two-word device nickname that does not collide with
 * currently online devices when space permits.
 */
export default function generateNickname(activeNicknames: Set<string>): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
    const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
    const candidate = `${adj} ${noun}`;
    if (!activeNicknames.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  for (const adj of ADJECTIVES) {
    for (const noun of NOUNS) {
      const candidate = `${adj} ${noun}`;
      if (!activeNicknames.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
  }

  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${adj} ${noun} ${activeNicknames.size + 1}`;
}
