const ABUSIVE_TERMS = new Set([
  "asshole",
  "bastard",
  "bitch",
  "bakchod",
  "bc",
  "behenchod",
  "bhosdi",
  "bhosda",
  "bhosdike",
  "bhenchod",
  "chodu",
  "bsdk",
  "chutiya",
  "chutiye",
  "cunt",
  "dick",
  "dumbass",
  "fuck",
  "fucker",
  "fuckoff",
  "fucking",
  "gandu",
  "gaand",
  "haramkhor",
  "harami",
  "idiot",
  "illbeatyou",
  "illkillyou",
  "illhurtyou",
  "iwillbeatyou",
  "iwillkill",
  "iwillkillyou",
  "iwillhurtyou",
  "killher",
  "killhim",
  "killme",
  "killthem",
  "killyou",
  "killyourself",
  "kys",
  "kamina",
  "kameena",
  "lawda",
  "laude",
  "lodu",
  "lund",
  "maardunga",
  "madarchod",
  "maderchod",
  "maarunga",
  "mardunga",
  "marja",
  "marunga",
  "mc",
  "motherfucker",
  "moron",
  "prick",
  "rape",
  "randi",
  "retard",
  "saala",
  "saale",
  "shit",
  "shitty",
  "slut",
  "suar",
  "stupid",
  "beatyou",
  "hurtyou",
  "whore",
  "godie",
  "killall"
]);

const MAX_TERM_LENGTH = Math.max(...[...ABUSIVE_TERMS].map((term) => term.length));
const LEET_TRANSLATION = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "$": "s", "@": "a", "!": "i" };

function normalizeToken(token) {
  return [...token].map((char) => LEET_TRANSLATION[char] || char).join("");
}

function isAbusiveTerm(value) {
  if (ABUSIVE_TERMS.has(value)) return true;
  if (!value.includes("*")) return false;

  const pattern = new RegExp(`^${value.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".")}$`);
  return [...ABUSIVE_TERMS].some((term) => pattern.test(term));
}

export function isBasicAbusiveMessage(text) {
  const tokens = (text.toLowerCase().normalize("NFKD").match(/[a-z0-9@$!*]+/g) || [])
    .map(normalizeToken);

  for (let start = 0; start < tokens.length; start += 1) {
    let combined = "";
    for (let end = start; end < tokens.length && combined.length < MAX_TERM_LENGTH; end += 1) {
      combined += tokens[end];
      if (isAbusiveTerm(combined)) return true;
    }
  }

  return false;
}
