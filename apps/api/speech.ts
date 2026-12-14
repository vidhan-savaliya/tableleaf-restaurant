import type { Row } from "../../packages/database/db.ts";

const numbers = [
  "zero shunya शून्य जीरो ज़ीरो",
  "one ek एक",
  "two do दो टू",
  "three teen तीन",
  "four chaar char चार",
  "five paanch panch पांच पाँच",
  "six chhe छह छः",
  "seven saat सात",
  "eight aath आठ",
  "nine nau नौ",
  "ten das दस",
  "eleven gyarah ग्यारह",
  "twelve barah बारह",
  "thirteen तेरह",
  "fourteen चौदह",
  "fifteen पंद्रह",
  "sixteen सोलह",
  "seventeen सत्रह",
  "eighteen अठारह",
  "nineteen उन्नीस",
  "twenty बीस",
];
const vocab: Record<string, string> = {
  पनीर: "paneer",
  टिक्का: "tikka",
  बटर: "butter",
  चिकन: "chicken",
  लैम्ब: "lamb",
  लैंब: "lamb",
  बिरयानी: "biryani",
  पंजाबी: "punjabi",
  समोसा: "samosa",
  समोसे: "samosa",
  तंदूरी: "tandoori",
  दाल: "dal",
  मखनी: "makhani",
  गार्लिक: "garlic",
  नान: "naan",
  नॉन: "naan",
  जीरा: "jeera",
  राइस: "rice",
  चावल: "rice",
  मसाला: "masala",
  गुलाब: "gulab",
  जामुन: "jamun",
  मैंगो: "mango",
  आम: "mango",
  लस्सी: "lassi",
  मिंट: "mint",
  लाइम: "lime",
  सोडा: "soda",
  टेबल: "table",
  मेज: "table",
  बुक: "book",
  बुकिंग: "booking",
  रिज़र्व: "reserve",
  रिजर्व: "reserve",
  आरक्षण: "reservation",
  रिजर्वेशन: "reservation",
  आज: "today",
  कल: "tomorrow",
  परसों: "day after tomorrow",
  रात: "pm",
  शाम: "pm",
  सुबह: "am",
  दोपहर: "pm",
  बजे: "baje",
  लोग: "people",
  लोगों: "people",
  लोगो: "people",
  मेहमानों: "people",
  व्यक्ति: "people",
  साढ़े: "half past",
  साढ़े: "half past",
  स्टाफ: "staff",
  मदद: "help",
  मेनू: "menu",
  मेन्यू: "menu",
  कीमत: "price",
  दाम: "price",
  कितने: "price",
  शाकाहारी: "vegetarian",
  वेज: "veg",
  खुलता: "open",
  खुलते: "open",
  बंद: "close",
  पता: "address",
  ऑर्डर: "order",
  आर्डर: "order",
  पिकअप: "pickup",
  और: "and",
  चाहिए: "chahiye",
  जोड़ो: "add",
  हटाओ: "remove",
  हटा: "remove",
  बदलो: "change",
  करना: "karna",
  हां: "yes",
  हाँ: "yes",
  जी: "ji",
  नहीं: "no",
  कन्फर्म: "confirm",
  कंफर्म: "confirm",
  रद्द: "cancel",
  कैंसिल: "cancel",
  बस: "done",
  हो: "ho",
  तीखा: "hot",
  मीडियम: "medium",
  माइल्ड: "mild",
  एलर्जी: "allergy",
  नमस्ते: "hello",
  सुझाओ: "recommend",
  फोन: "phone",
  नंबर: "number",
  डबल: "double",
  ट्रिपल: "triple",
  haan: "yes",
  han: "yes",
  nahi: "no",
  nhi: "no",
  pakka: "confirm",
  namaste: "hello",
  chahie: "chahiye",
  aaj: "today",
  kal: "tomorrow",
  parso: "day after tomorrow",
  shaam: "pm",
  sham: "pm",
  raat: "pm",
  subah: "am",
  log: "people",
  logon: "people",
  saadhe: "half past",
  sadhe: "half past",
  bas: "done",
  aur: "and",
  hatao: "remove",
  teekha: "hot",
  daal: "dal",
  panir: "paneer",
  nan: "naan",
  naans: "naan",
  samosas: "samosa",
  biriyani: "biryani",
  paneer: "paneer",
  jeera: "jeera",
  jira: "jeera",
  tika: "tikka",
  tikkas: "tikka",
  lassis: "lassi",
};
numbers.forEach((line, n) =>
  line.split(" ").forEach((w) => (vocab[w] = String(n))),
);
export function normalize(input: string) {
  const hindi =
    /[\u0900-\u097f]|\b(mujhe|chahiye|baje|kal|log|karna|kardo|ek|aur|teen|chaar|dedo|dena|bhai|karo|hai|haan|aaj|na|kar|paanch|do paneer|do butter|do garlic)\b/i.test(
      input,
    );
  return input
    .toLowerCase()
    .normalize("NFC")
    .replace(/(\d)\.(00|30)\b/g, "$1:$2")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 2406))
    .replace(/([ap])\.\s*m\.?/g, "$1m")
    .replace(/\b(?:garlic non|garlic none|garlic nan)\b/g, "garlic naan")
    .replace(/\b(?:butter checking|butter chick in)\b/g, "butter chicken")
    .replace(/\b(?:panera|pioneer|panier) (tikka|tika|butter)\b/g, "paneer $1")
    .replace(/[\p{L}\p{M}]+/gu, (w) =>
      w === "do" && !hindi ? w : Object.hasOwn(vocab, w) ? vocab[w] : w,
    )
    .replace(/\b(?:thirty|तीस)\b/g, "30")
    .replace(/\bhalf past (\d{1,2})\b/g, "$1:30")
    .replace(/\b(am|pm) (?:को |ke )?(\d{1,2}(?::30)?)\b/g, "$2 $1")
    .replace(/\b(\d{1,2}) 30\b/g, "$1:30")
    .replace(/\b(\d{1,2}) baje (am|pm)\b/g, "$1 $2")
    .replace(/[?!।.,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function readPhone(text: string) {
  return text
    .replace(
      /^(?:my |mera |मेरा )?(?:mobile |phone )?(?:number )?(?:is |hai |है |it is )?/,
      "",
    )
    .replace(/\b(?:oh|o)\b/g, "0")
    .replace(/(double|triple) (\d)/g, (_, n, d) =>
      d.repeat(n === "double" ? 2 : 3),
    )
    .replace(/[ ()-]/g, "");
}
const days = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
const months =
  "january february march april may june july august september october november december".split(
    " ",
  );
export function bookingFields(text: string, today: string, step?: string) {
  const fields: {
    party?: number;
    date?: string;
    time?: string;
    ambiguous?: number;
  } = {};
  const addDays = (n: number) =>
    new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  const weekday = days.findIndex((d) => text.split(" ").includes(d));
  const iso = text.match(/\b\d{4}-\d\d-\d\d\b/)?.[0];
  let requested = iso;
  if (!requested)
    for (const [i, month] of months.entries()) {
      const m = text.match(
        new RegExp(
          "\\b(?:" +
            month +
            " (\\d{1,2})|(\\d{1,2})(?:st|nd|rd|th)? (?:of )?" +
            month +
            ")(?:st|nd|rd|th)?(?: (\\d{4}))?\\b",
        ),
      );
      if (m) {
        const suffix =
          "-" +
          String(i + 1).padStart(2, "0") +
          "-" +
          String(m[1] || m[2]).padStart(2, "0");
        requested = (m[3] || today.slice(0, 4)) + suffix;
        if (!m[3] && requested < today)
          requested = String(+today.slice(0, 4) + 1) + suffix;
        text = text.replace(m[0], " ");
        break;
      }
    }
  if (requested) {
    if (
      !Number.isFinite(Date.parse(requested)) ||
      addDays((Date.parse(requested) - Date.parse(today)) / 86400000) !==
        requested
    )
      fields.date = "";
    else fields.date = requested;
    text = text.replace(requested, " ");
  } else if (/\bday after tomorrow\b/.test(text)) fields.date = addDays(2);
  else if (/\btomorrow\b/.test(text)) fields.date = addDays(1);
  else if (/\b(today|tonight)\b/.test(text)) fields.date = today;
  else if (weekday >= 0)
    fields.date = addDays((weekday - new Date(today).getUTCDay() + 7) % 7 || 7);
  const party =
    text.match(/\b(\d{1,3}) (?:people|guests?|persons?|seats?|pax)\b/) ||
    text.match(
      /\b(?:party of|for|of|table|group of) (\d{1,3})\b(?!:| ?(?:am|pm|baje)\b)/,
    ) ||
    ((step === "party" || step === "confirm") &&
      text.match(/^(?:make (?:it|that) )?(\d{1,3})(?: please)?$/));
  if (party) fields.party = Number(party[1]);
  const time =
    text.match(/\b(\d{1,2})(?::(\d\d))? *(am|pm|baje)\b/) ||
    text.match(/\b(\d{1,2}):(\d\d)\b/) ||
    text.match(/\b(?:at|time to) (\d{1,2})\b/) ||
    (step === "time" && text.match(/^(\d{1,2})$/));
  if (time) {
    let h = +time[1];
    const minutes = time[2] || "00";
    const meridian = time[3] === "baje" ? undefined : time[3];
    if (
      h > 23 ||
      !["00", "30"].includes(minutes) ||
      (meridian && (h < 1 || h > 12))
    )
      fields.time = "";
    else {
      if (meridian) h = (h % 12) + (meridian === "pm" ? 12 : 0);
      else if (h >= 1 && h <= 11 && !time[1].startsWith("0")) {
        if (/\b(tonight|evening|dinner)\b/.test(text)) h += 12;
        else fields.ambiguous = h;
      }
      fields.time = String(h).padStart(2, "0") + ":" + minutes;
    }
  }
  return fields;
}

export function findDishes(text: string, items: Row[]) {
  const names = items
    .map((d) => ({ d, name: normalize(d.name) }))
    .filter((i) => i.name);
  const matches: { dish: Row; start: number; end: number }[] = [];
  const padded = " " + text + " ";
  for (const { d, name } of names) {
    const aliases = [name];
    for (const word of name.split(" ")) {
      if (
        ["naan", "samosa", "biryani", "lassi", "dal", "gulab"].includes(word) &&
        names.filter((n) => n.name.split(" ").includes(word)).length === 1
      )
        aliases.push(word);
    }
    for (const alias of aliases) {
      let pos = padded.indexOf(" " + alias + " ");
      while (pos >= 0) {
        matches.push({ dish: d, start: pos, end: pos + alias.length });
        pos = padded.indexOf(" " + alias + " ", pos + 1);
      }
    }
  }
  let last = -1;
  return matches
    .sort((a, b) => a.start - b.start || b.end - a.end)
    .filter((m) => {
      if (m.start < last) return false;
      last = m.end;
      return true;
    })
    .map((m, i, all) => {
      const before = text
        .slice(all[i - 1]?.end || 0, m.start)
        .split(/\b(?:and|plus|with|also)\b/)
        .at(-1)!
        .trim();
      const after = text
        .slice(m.end, all[i + 1]?.start ?? text.length)
        .split(/\b(?:and|plus|with|also)\b/)[0]
        .trim();
      const qty = before.match(
        /\b(\d+)(?: (?:plates? of|portions? of|pieces? of|hot|mild|medium))?$/,
      )?.[1];
      const choice = m.dish.options.find(
        (o: string) =>
          before.endsWith(normalize(o)) || after.startsWith(normalize(o)),
      );
      return { dish: m.dish, qty: qty === undefined ? 1 : Number(qty), choice };
    });
}
