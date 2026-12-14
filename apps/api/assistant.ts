import { randomUUID } from "node:crypto";
import { type Row, type Query } from "../../packages/database/db.ts";
import { money, phone, type Line } from "../../packages/shared/model.ts";
import { check, reserve, checkSlot, quote, Problem } from "./service.ts";
import { bookingFields, findDishes, normalize, readPhone } from "./speech.ts";

export async function exchange(
  q: Query,
  r: Row,
  message: string,
  channel: "chat" | "voice",
  conversation?: string,
  language = "en-IN",
  cart: Line[] = [],
) {
  // Read a fresh restaurant-scoped snapshot in one round trip, including owner controls.
  const [a] = await q(
    "select a.*, (select coalesce(json_agg(i order by i.position,i.name),'[]') from menu_items i where i.restaurant_id=a.restaurant_id) dishes,(select coalesce(json_agg(c),'[]') from categories c where c.restaurant_id=a.restaurant_id) categories from agent_configurations a where restaurant_id=$1",
    [r.id],
  );
  check(
    a.chat && (channel !== "voice" || a.voice),
    "This channel is disabled.",
    403,
  );
  const items: Row[] = a.dishes;
  const [row] = conversation
    ? await q(
        "select id,state,updated_at from conversations where restaurant_id=$1 and id=$2 and channel<>'phone' for update",
        [r.id, conversation],
      )
    : await q(
        "insert into conversations(restaurant_id,channel) values($1,$2) returning id,state,updated_at",
        [r.id, channel],
      );
  check(row, "Conversation unavailable.", 404);
  let state: Row =
    Date.now() - new Date(row.updated_at).getTime() > 1800000 ? {} : row.state;
  const hi = language === "hi-IN";
  const translations = new Map<string, string>();
  const L = (en: string, hindi: string) => {
    if (hi) translations.set(hindi, en);
    return hi ? hindi : en;
  };
  const text = normalize(message);
  const hits = findDishes(text, items);
  const enabled = (topic: string) => a.topics.includes(topic);
  const live = items.filter((i) => i.available);
  const digits = readPhone(text);
  const result: Row = {};
  const cancel = L("Cancel", "रद्द");
  const staff = L("Staff", "स्टाफ");
  const done = L("Review cart", "कार्ट दिखाओ");
  const suggestions = [
    ...(enabled("menu") ? [L("Veg options", "वेज मेन्यू")] : []),
    ...(enabled("reservations") ? [L("Reserve", "टेबल बुक")] : []),
    staff,
  ];
  async function reply(
    text: string,
    summary: string,
    step?: string,
    choices?: string[],
  ) {
    if (step === "end") state = {};
    else if (step) state.step = step;
    await q(
      "update conversations set summary=$1,state=$2,channel=$3,updated_at=now() where restaurant_id=$4 and id=$5",
      [summary, JSON.stringify(state), channel, r.id, row.id],
    );
    let english = text;
    if (hi)
      for (const [h, e] of [...translations].sort(
        (a, b) => b[0].length - a[0].length,
      ))
        if (h) english = english.replaceAll(h, () => e);
    return {
      conversation: row.id,
      text,
      english: hi ? english : undefined,
      finished: step === "end",
      choices: choices ?? (state.kind ? [cancel, staff] : suggestions),
      ...result,
    };
  }
  if (
    /^(cancel( (it|that|order|reservation))?|stop|start over|never mind|reset|cancel कर दो|cancel कर 2)$/.test(
      text,
    )
  )
    return reply(
      L(
        "Cleared the conversation. Your cart is unchanged.",
        "बातचीत बंद कर दी है। कार्ट में कोई बदलाव नहीं हुआ।",
      ),
      "Cancelled draft",
      "end",
    );
  if (state.kind && state.kind !== "handoff" && !enabled(state.kind))
    return reply(
      L(
        "That service is turned off. You can ask for staff.",
        "यह सुविधा बंद है। आप स्टाफ से पूछ सकते हैं।",
      ),
      "Service unavailable",
      "end",
    );
  if (state.step === "handoff") {
    if (!phone.safeParse(digits).success)
      return reply(
        L(
          "What number should staff use to reach you? You can type it.",
          "स्टाफ किस नंबर पर आपसे संपर्क करे? आप नंबर टाइप भी कर सकते हैं।",
        ),
        "Awaiting callback number",
      );
    await q(
      "insert into handoffs(restaurant_id,conversation_id,contact) values($1,$2,$3)",
      [r.id, row.id, digits],
    );
    return reply(
      L(
        "Your request has been sent to the restaurant.",
        "आपका संदेश रेस्टोरेंट को भेज दिया है।",
      ),
      "Callback sent",
      "end",
    );
  }
  if (
    /\b(staff|human|manager|complaint|allergy|allergies|allergic|allergen|allergens)\b/.test(
      text,
    )
  ) {
    const allergens = hits[0]?.dish.allergens;
    const warning = /allerg/.test(text)
      ? (allergens
          ? L("Listed allergens include ", "इसमें ये एलर्जी वाले पदार्थ दर्ज हैं ") +
            allergens +
            ". "
          : "") +
        L(
          "Please check allergies with staff. ",
          "एलर्जी के बारे में स्टाफ से ज़रूर पूछें। ",
        )
      : "";
    state = { kind: "handoff" };
    return reply(
      warning +
        L(
          "What number can staff call you on?",
          "स्टाफ आपको किस नंबर पर कॉल करे?",
        ) +
        (a.contact ? " " + a.contact : ""),
      "Callback requested",
      "handoff",
      [cancel],
    );
  }
  const hours = r.opens.slice(0, 5) + " – " + r.closes.slice(0, 5);
  if (
    enabled("info") &&
    /\b(hours|open|close|timings|closing|opening)\b/.test(text)
  )
    return reply(
      L("We’re open daily from ", "हम रोज़ खुले हैं ") +
        hours +
        L(" local time.", " स्थानीय समय के अनुसार।"),
      "Opening hours",
    );
  if (
    enabled("info") &&
    /\b(address|location|contact|policies|info|information|parking|located)\b/.test(
      text,
    )
  )
    return reply(
      [r.address, r.phone, a.info].filter(Boolean).join(". ") ||
        L(
          "I don’t have that detail. Would you like staff to help?",
          "यह जानकारी उपलब्ध नहीं है। क्या आप स्टाफ से बात करना चाहेंगे?",
        ),
      "Restaurant information",
    );
  const bookingIntent = /\b(reserve|reservation|book|booking|table)\b/.test(
    text,
  );
  const orderIntent =
    /\b(order|add|pickup|pick up|takeaway|take away|chahiye|dena|dedo|bring|i want|i would like|i'd like|can i get|can i have|give me|remove|delete)\b/.test(
      text,
    ) || /मुझे|देना|कार्ट में/.test(message);
  const asking =
    /\b(price|cost|how much|tell me about|what is|ingredients|available|contain|describe|how spicy|what's in|do you have|how many|what are)\b/.test(
      text,
    );
  if (
    enabled("menu") &&
    asking &&
    !hits.length &&
    state.lastDish &&
    /\b(it|that|this)\b|इसका|उसका/.test(text)
  ) {
    const dish = items.find((i) => i.id === state.lastDish);
    if (dish) hits.push({ dish, qty: 1, choice: undefined });
  }
  if (
    enabled("menu") &&
    hits.length &&
    (asking ||
      (!orderIntent &&
        !state.kind &&
        !/\b\d+\b/.test(text) &&
        !/please/.test(text)))
  ) {
    const dish = hits[0].dish;
    state.lastDish = dish.id;
    return reply(
      dish.name +
        " " +
        (dish.available ? money(dish.price) : L("is sold out", "उपलब्ध नहीं है")) +
        ". " +
        dish.description +
        (dish.allergens
          ? L(" Contains ", " इसमें शामिल हैं ") + dish.allergens + "."
          : ""),
      "Dish inquiry",
      undefined,
      dish.available && !state.kind && enabled("orders")
        ? [L("Add it", "इसे जोड़ो"), ...suggestions]
        : undefined,
    );
  }
  const category = a.categories.find((c: Row) =>
    normalize(c.name)
      .split(/ & | /)
      .some((w) => w.length >= 4 && text.split(" ").includes(w)),
  );
  const more = /^(more|next|more options|and|और दिखाओ)$/.test(text);
  if (
    enabled("menu") &&
    !bookingIntent &&
    !hits.length &&
    (category ||
      /\b(menu|dishes|food|veg|vegetarian|recommend|suggest|recommendations|specials|best|options|drinks|dessert)\b/.test(
        text,
      ) ||
      more)
  ) {
    if (!more || !state.list) {
      const veg = /\b(veg|vegetarian)\b/.test(text);
      const budget = text.match(
        /\b(?:under|below|less than) (?:₹|rs |rupees )?(\d+)/,
      );
      const matches = live.filter(
        (i) =>
          (!category || i.category_id === category.id) &&
          (!veg || i.veg) &&
          (!budget || i.price < +budget[1] * 100),
      );
      state.list = matches
        .sort((x, y) => Number(y.featured) - Number(x.featured))
        .map((i) => i.id);
      state.page = 0;
    }
    const candidates = state.list
      .map((id: string) => live.find((i) => i.id === id))
      .filter(Boolean);
    const batch: Row[] = candidates.slice(state.page, state.page + 3);
    state.page += 3;
    const next = state.page < candidates.length;
    if (!next) state.page = 0;
    if (!batch.length)
      return reply(
        L(
          "I couldn’t find a match. Try another category.",
          "ऐसी कोई डिश नहीं मिली। कोई और श्रेणी चुनें।",
        ),
        "No menu matches",
      );
    state.lastDish = batch[0].id;
    return reply(
      batch.map((i) => i.name + " " + money(i.price)).join(", ") +
        (next
          ? L(". Say more for the next options.", ". और सुनने के लिए ‘और’ कहें।")
          : "."),
      "Menu suggestions",
      undefined,
      [...batch.map((i) => i.name), ...(next ? [L("More", "और")] : [])],
    );
  }
  const confirm =
    /^(?:ji )?(?:yes|confirm|yes please|yes confirm|yes i confirm|go ahead|please confirm|confirm it|yes please confirm|yes kar do|yes kar 2|yes कर 2|confirm कर 2|yes ji|yes confirm करो|yes confirm कर 2)$/.test(
      text,
    );
  if (bookingIntent && state.kind !== "reservations" && !hits.length)
    state = { kind: "reservations", data: { request_id: randomUUID() } };
  if (state.kind === "reservations") {
    const d = state.data;
    if (state.step === "confirm" && confirm) {
      try {
        await reserve(q, r, d, channel);
        return reply(
          L(
            "Reservation requested. The restaurant still needs to confirm.",
            "बुकिंग का अनुरोध भेज दिया है। रेस्टोरेंट से पुष्टि मिलनी बाकी है।",
          ),
          "Reservation requested for " + d.party,
          "end",
        );
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        delete state.time;
        return reply(
          L(
            e.message + " What other time works?",
            "यह समय उपलब्ध नहीं है। दूसरा समय बताइए।",
          ),
          "Slot unavailable",
          "time",
        );
      }
    }
    if (state.step === "confirm" && /^(no|nope)$/.test(text))
      return reply(
        L(
          "I haven’t submitted it. What would you like to change?",
          "अनुरोध नहीं भेजा है। आप क्या बदलना चाहेंगे?",
        ),
        "Editing reservation",
        "edit",
        [L("Change time", "समय बदलो"), cancel],
      );
    if (/^(change (the )?time|समय change)$/.test(text)) delete state.time;
    if (/^(change (the )?name|नाम change)$/.test(text)) delete d.guest;
    if (
      /^(change (the )?(phone|number|phone number)|number change)$/.test(text)
    )
      delete d.phone;
    const fields = bookingFields(text, r.today, state.step);
    if (fields.party !== undefined) d.party = fields.party;
    if (fields.date !== undefined) state.date = fields.date;
    if (fields.time !== undefined) {
      state.time = fields.time;
      state.ambiguous = fields.ambiguous;
    }
    if (state.ambiguous && /^(am|pm)$/.test(text)) {
      state.time =
        String(+state.ambiguous + (text === "pm" ? 12 : 0)).padStart(2, "0") +
        state.time.slice(2);
      delete state.ambiguous;
    }
    if (phone.safeParse(digits).success) d.phone = digits;
    const named = message.match(
      /(?:my name is|under the name|name is|name to|मेरा नाम|mera naam)\s+([\p{L}\p{M} .'-]+)/iu,
    )?.[1];
    const guest = (
      named ||
      (state.step === "name" &&
      !Object.keys(fields).length &&
      !bookingIntent &&
      !confirm
        ? message
        : "")
    )
      .replace(/[.?!।]+$/, "")
      .replace(/ (hai|है)$/i, "")
      .trim();
    if (/^[\p{L}\p{M} .'-]{1,60}$/u.test(guest) && !asking) d.guest = guest;
    if (!d.party || d.party > r.max_party)
      return reply(
        d.party
          ? L(
              "We take parties of up to " + r.max_party + ". How many guests?",
              "अधिकतम " + r.max_party + " लोग आ सकते हैं। कितने लोग होंगे?",
            )
          : L("How many guests?", "कितने लोग आएँगे?"),
        "Awaiting party size",
        "party",
        ["2", "4", "6", cancel],
      );
    if (!state.date || state.date < r.today)
      return reply(
        L(
          "Which date? You can say tomorrow or Friday.",
          "किस दिन? आज, कल या तारीख बताइए।",
        ),
        "Awaiting date",
        "date",
        [L("Today", "आज"), L("Tomorrow", "कल"), cancel],
      );
    if (state.ambiguous)
      return reply(
        L("Did you mean morning or evening?", "सुबह या शाम?"),
        "Clarify time",
        "meridian",
        ["AM", "PM", cancel],
      );
    if (!state.time)
      return reply(
        L(
          "What time? Choose the hour or half hour, like 7:30 PM.",
          "कितने बजे? जैसे शाम के साढ़े सात बजे।",
        ),
        "Awaiting time",
        "time",
      );
    d.slot = state.date + "T" + state.time;
    if (state.checked !== d.slot + "-" + d.party) {
      try {
        await checkSlot(q, r, d.slot, d.party);
        state.checked = d.slot + "-" + d.party;
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        delete state.time;
        return reply(
          L(
            e.message + " Try another time or date.",
            "समय उपलब्ध नहीं है। दूसरा समय या दिन चुनें। " + hours,
          ),
          "Slot unavailable",
          "time",
        );
      }
    }
    if (!d.guest)
      return reply(
        L(
          "That slot is available. What name should I use?",
          "यह समय उपलब्ध है। बुकिंग किस नाम से करें?",
        ),
        "Collecting reservation",
        "name",
      );
    if (!d.phone)
      return reply(
        L(
          "What’s your phone number? You can type it for privacy.",
          "आपका फोन नंबर क्या है? आप इसे टाइप भी कर सकते हैं।",
        ),
        "Awaiting phone",
        "phone",
      );
    const when = new Intl.DateTimeFormat(hi ? "hi-IN" : "en-IN", {
      weekday: "short",
      day: "numeric",
      month: "long",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "UTC",
    }).format(new Date(d.slot + ":00Z"));
    const ending = d.phone.slice(-4).split("").join(" ");
    return reply(
      L(
        "Table for " +
          d.party +
          " on " +
          when +
          ", for " +
          d.guest +
          ", phone ending in " +
          ending +
          ". Say confirm or tell me what to change.",
        d.guest +
          " के नाम पर " +
          d.party +
          " लोगों के लिए " +
          when +
          "। फोन के आखिरी अंक " +
          ending +
          "। कन्फर्म करें या बदलाव बताएं।",
      ),
      "Awaiting confirmation",
      "confirm",
      [L("Confirm", "कन्फर्म"), L("Change time", "समय बदलो"), cancel],
    );
  }
  const review =
    /^(review cart|show (?:my )?cart|cart|done|done please|finish|checkout|check out|that is all|that's all|place (my |the )?order|confirm|कार्ट दिखाओ|done ho गया|कार्ट)$/.test(
      text,
    );
  if (review && state.step !== "option") {
    if (!cart.length)
      return reply(
        L(
          "Your cart is empty. Which dish would you like?",
          "आपका कार्ट खाली है। क्या मँगाना चाहेंगे?",
        ),
        "Empty cart",
        "dish",
      );
    result.review = true;
    return reply(
      L(
        "Review your cart and tap Place order to send it to the kitchen.",
        "कार्ट जाँचें और किचन में भेजने के लिए Place order दबाएँ।",
      ),
      "Reviewing cart",
      "end",
    );
  }
  if (
    enabled("orders") &&
    (state.kind === "orders" ||
      orderIntent ||
      hits.length ||
      state.step === "dish" ||
      (cart.length && /\b(make it|make that|change|undo)\b/.test(text)))
  ) {
    if (state.kind !== "orders")
      state = { kind: "orders", lastDish: state.lastDish, pending: [] };
    const pending: Line[] = (state.pending ??= []);
    const missing = pending.find(
      (l) => !l.choice && items.find((i) => i.id === l.id)?.options.length,
    );
    const remove = /\b(remove|delete|take out|undo)\b/.test(text);
    const change = /\b(make (?:it|that)|change|instead|quantity|update)\b/.test(
      text,
    );
    if (remove || change) {
      const next = cart.map((l) => ({ ...l }));
      const idx = hits.length
        ? next.findLastIndex((l) => l.id === hits[0].dish.id)
        : next.length - 1;
      if (idx < 0)
        return reply(
          L(
            "Which item in your cart should I change?",
            "कार्ट की कौन सी डिश बदलनी है?",
          ),
          "Clarify change",
        );
      const qty = text.match(/\b\d{1,2}\b/)?.[0];
      const option = items
        .find((i) => i.id === next[idx].id)
        ?.options.find((o: string) => text.split(" ").includes(normalize(o)));
      if (remove) next.splice(idx, 1);
      else if (qty && +qty >= 1 && +qty <= 30) next[idx].qty = +qty;
      else if (option) next[idx].choice = option;
      else
        return reply(
          L(
            "Tell me the new quantity or spice level.",
            "नई मात्रा या मसाले का स्तर बताइए।",
          ),
          "Clarify change",
        );
      result.cart = next;
      return reply(
        L("Updated your cart.", "कार्ट बदल दिया है।"),
        "Cart updated",
        "dish",
        [done, cancel],
      );
    }
    if (missing) {
      const d = items.find((i) => i.id === missing.id)!;
      const o = d.options.find((v: string) =>
        (" " + text + " ").includes(" " + normalize(v) + " "),
      );
      if (o) missing.choice = o;
    } else {
      if (
        !hits.length &&
        state.lastDish &&
        /\b(it|that|same)\b|इसे/.test(text)
      ) {
        const dish = items.find((i) => i.id === state.lastDish);
        if (dish) hits.push({ dish, qty: 1, choice: undefined });
      }
      if (!hits.length)
        return reply(
          L(
            "What would you like to add? You can name several dishes together.",
            "क्या जोड़ना है? आप एक साथ कई डिश बता सकते हैं।",
          ),
          "Choosing dishes",
          "dish",
          live.slice(0, 3).map((i) => i.name),
        );
      if (hits.some((h) => !h.dish.available))
        return reply(
          L(
            "One of those dishes is sold out. Nothing added.",
            "एक डिश उपलब्ध नहीं है। कुछ नहीं जोड़ा गया।",
          ),
          "Sold out",
          "dish",
        );
      if (
        hits.some((h) => h.qty < 1 || h.qty > 30) ||
        cart.length + hits.length > 40
      )
        return reply(
          L(
            "Choose 1 to 30 of each dish, up to 40 lines.",
            "हर डिश की मात्रा 1 से 30 तक रखें।",
          ),
          "Quantity limit",
          "dish",
        );
      for (const h of hits)
        pending.push({
          id: h.dish.id,
          qty: h.qty,
          choice: h.choice || "",
          note: "",
          price: h.dish.price,
        });
    }
    for (const line of pending) {
      const d = items.find((i) => i.id === line.id);
      if (!d?.available) {
        state.pending = [];
        return reply(
          L("That dish is no longer available.", "वह डिश अब उपलब्ध नहीं है।"),
          "Menu changed",
          "dish",
        );
      }
      if (d.options.length && !line.choice)
        return reply(
          d.name +
            L(" — which option? ", " के लिए कौन सा विकल्प? ") +
            d.options.join(", ") +
            "?",
          "Choosing option",
          "option",
          [...d.options, cancel],
        );
    }
    const next = [...cart, ...pending];
    try {
      const { lines, total } = await quote(q, r, {
        request_id: randomUUID(),
        items: next,
      });
      result.cart = next;
      const names = lines
        .slice(cart.length)
        .map(
          (l) => l.qty + " " + l.name + (l.choice ? " (" + l.choice + ")" : ""),
        )
        .join(", ");
      state.lastDish = pending.at(-1)?.id;
      state.pending = [];
      return reply(
        L(
          "Added " +
            names +
            ". Your cart is " +
            money(total) +
            ". Anything else?",
          names + " कार्ट में जोड़ दिया। कुल " + money(total) + "। और कुछ?",
        ),
        "Added dishes to cart",
        "dish",
        [done, L("Remove last", "हटाओ"), cancel],
      );
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      state.pending = [];
      return reply(e.message, "Menu changed", "dish");
    }
  }
  if (
    /^(hi|hello|hey|help|good morning|good evening|thanks|thank you)$/.test(
      text,
    )
  )
    return reply(
      L(
        "Hi! What can I help you find at " + r.name + "?",
        "नमस्ते! आप क्या खाना चाहेंगे?",
      ),
      "Greeting",
    );
  return reply(
    L(
      "I can only help with this restaurant. Try a dish name, hours, a table booking or staff.",
      "मैं सिर्फ़ इस रेस्टोरेंट के बारे में मदद कर सकता हूँ। कोई डिश, समय या बुकिंग बताइए।",
    ),
    "Help offered",
  );
}
