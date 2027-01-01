// Ported from legacy-src/games-config.js (generated, then maintained by hand).
import type { CollectionConfig } from "@/lib/collection/types";
import { SOURCES, SOURCES_FROM } from "@/supabase/functions/_shared/rows";

// What the form offers. The `platforms` table knows more (GOG, PlayStation 4…):
// a game saved with one of those keeps it.
const PLATFORMS = ["Steam", "Epic Games", "Xbox app (PC)", "Other PC", "Xbox Series X|S", "PlayStation 5", "Nintendo Switch 2", "Nintendo Switch"];

// Got without paying: left out of the money stats.
const NOT_PAID = ["Game Pass", "Family Sharing", "Pirated", "Gift", "Free"];

export const games: CollectionConfig = {
  key: "games",
  brand: "Backlog",
  kicker: "// games",
  noun: "game",
  nounPlural: "games",
  fields: { score: "score", hours: "hours", price: "price", platform: "platform" },
  addLabel: "+ Add game",
  reviewLabel: "My thoughts",
  reviewPlaceholder: "What you liked, what you didn't…",
  reviewEmpty: "No notes yet.",
  emptyTitle: "Your backlog is empty",
  emptySub: "Add your first game to get started.",
  searchFields: ["title", "tags", "platform", "source", "sourceFrom", "status", "review"],
  tagField: "tags",
  statusField: "status",
  statuses: [
    {
      value: "playing",
      label: "Playing",
      dot: "var(--accent)",
      glow: "0 0 8px color-mix(in srgb, var(--accent) 70%, transparent)",
      text: "var(--accent)",
      reelDot: "var(--accent)",
      reelGlow: true,
    },
    // Its own colour, so Played and Backlog differ by more than a 7px dot.
    { value: "played", label: "Played", dot: "var(--accent3)", glow: "none", text: "var(--accent4)", reelDot: "var(--accent3)" },
    {
      value: "backlog",
      label: "Backlog",
      dot: "transparent",
      glow: "inset 0 0 0 1.5px var(--dim)",
      text: "var(--muted)",
      reelDot: "var(--muted)",
    },
  ],
  defaultStatus: "backlog",
  statusFilters: [
    { value: "all", label: "All" },
    { value: "playing", label: "Playing" },
    { value: "played", label: "Played" },
    { value: "backlog", label: "Backlog" },
  ],
  // How each game was got: its own filter row (Owned is a flag, not a status).
  categoryField: "source",
  categoryLabel: "How I got it",
  dynamicCategories: true,
  derive: (g) => {
    if (g.source) return g;
    // Before "how I got it" had its own field, Pirated and GamePass were platforms.
    if (g.platform === "Pirated") return { ...g, source: "Pirated", platform: "" };
    if (g.platform === "GamePass") return { ...g, source: "Game Pass", platform: "" };
    if (g.owned || Number(g.price) > 0) return { ...g, source: "Bought" };
    return g;
  },
  table: {
    columns: [
      {
        key: "title",
        label: "Title",
        kind: "text",
        width: "1.7fr",
        mobileWidth: "1fr",
        sortable: true,
        primary: true,
      },
      { key: "tags", label: "Tags", kind: "tags", width: "1.35fr", hideMobile: true },
      { key: "status", label: "Status", kind: "status", width: "108px", mobileWidth: "78px", sortable: true },
      // Played / to beat in one column, named in the header: "30h / 15h", "— / 15h" before starting.
      {
        key: "hours",
        of: "hltb",
        names: ["played", "HLTB"],
        label: "Played / HLTB",
        kind: "pair",
        width: "128px",
        hideMobile: true,
        right: true,
        mono: true,
        unit: "h",
        color: "var(--text2)",
        sortable: true,
      },
      {
        key: "score",
        label: "Score",
        kind: "score",
        width: "58px",
        mobileWidth: "50px",
        right: true,
        mono: true,
        sortable: true,
      },
    ],
    chevron: { width: "26px", mobileWidth: "22px" },
  },
  detail: {
    reviewField: "review",
    fields: [
      {
        key: "releaseDate",
        label: "Release",
        kind: "text",
        empty: "—",
        searchLink: {
          url: "https://www.google.com/search?q={title} release date",
          title: "Search release date",
          pulseWhenEmpty: true,
        },
      },
      { key: "yearCompleted", label: "Completed", kind: "text", empty: "—" },
      { key: "owned", label: "Owned", kind: "yesno" },
      { key: "platform", label: "Platform", kind: "text", empty: "—" },
      { key: "source", label: "How I got it", kind: "text", empty: "—" },
      { key: "sourceFrom", label: "From", kind: "text", empty: "—", showWhen: { field: "source", in: SOURCES_FROM } },
      {
        key: "price",
        label: "Price",
        kind: "money2",
        empty: "—",
        searchLink: {
          url: "https://store.steampowered.com/search?term={title}",
          title: "Search Steam price",
          pulseWhenEmpty: true,
        },
      },
      { key: "purchaseDate", label: "Got it", kind: "text", empty: "—" },
    ],
    cornerLink: { field: "hltb", url: "https://howlongtobeat.com/?q={title}", label: "HLTB ↗", pulseWhenEmpty: true },
  },
  modal: {
    titleField: "title",
    // What a new game needs (and the point of the tracker: your score and your thoughts),
    // then the rest under "More details".
    groups: [
      {
        cols: 1,
        fields: [{ key: "title", label: "Title", kind: "text", placeholder: "Game title", dupCheck: true }],
      },
      { cols: 1, fields: [{ key: "status", label: "Status", kind: "status" }] },
      { cols: 1, fields: [{ key: "tags", label: "Tags", kind: "tags" }] },
      { cols: 3, fields: [{ key: "score", label: "Score /10", kind: "number", min: 0, max: 10, step: 0.5, dockBeside: true }] },
      {
        cols: 1,
        fields: [{ key: "review", label: "My thoughts", kind: "longtext", placeholder: "What you liked, what you didn't…" }],
      },
      {
        cols: 2,
        more: true,
        pinDocked: true,
        fields: [
          { key: "hours", label: "Hours played", kind: "number", min: 0, step: 0.5, warnRatio: { vs: "hltb", times: 10, vsLabel: "HLTB" } },
          { key: "hltb", label: "HLTB", kind: "number", min: 0, step: 0.5 },
        ],
      },
      {
        cols: 2,
        more: true,
        fields: [
          { key: "releaseDate", label: "Release date", kind: "date" },
          { key: "yearCompleted", label: "Year completed", kind: "number", min: 1980, max: 2030 },
        ],
      },
      {
        cols: 1,
        more: true,
        fields: [{ key: "source", label: "How I got it", kind: "enum", options: SOURCES }],
      },
      {
        cols: 1,
        more: true,
        showWhen: { field: "source", in: SOURCES_FROM },
        fields: [{ key: "sourceFrom", label: "From", kind: "combo", placeholder: "Who it's from", suggestMax: 3 }],
      },
      {
        cols: 1,
        more: true,
        fields: [{ key: "platform", label: "Platform", kind: "enum", options: PLATFORMS }],
      },
      {
        cols: 2,
        more: true,
        fields: [
          { key: "price", label: "Price", kind: "number", min: 0, step: 0.01 },
          { key: "purchaseDate", label: "Date I got it", kind: "date" },
        ],
      },
      { cols: 1, more: true, fields: [{ key: "owned", label: "Owned", kind: "toggle", onColor: "var(--accent)" }] },
    ],
    numberFields: ["score", "hours", "hltb", "price"],
    yearFields: ["yearCompleted"],
    boolFields: ["owned"],
    textFields: ["platform", "source", "sourceFrom", "releaseDate", "purchaseDate", "review"],
  },
  roulette: {
    defaultStatus: "backlog",
    statusFilters: [
      { value: "backlog", label: "Backlog" },
      { value: "owned", label: "Owned", bool: "owned" },
      { value: "all", label: "All" },
    ],
    band: {
      label: "Length · HLTB",
      field: "hltb",
      options: [
        { value: "any", label: "Any" },
        { value: "short", label: "< 12h", max: 12 },
        { value: "medium", label: "12–35h", min: 12, max: 35 },
        { value: "long", label: "35h+", min: 35 },
      ],
    },
    reelSub: [
      { field: "hltb", tpl: "{v}h" },
      { field: "score", tpl: "★ {v}" },
    ],
    winnerScoreField: "score",
    winnerSubField: "hltb",
    winnerSubSuffix: "h to beat",
    startAction: { field: "status", value: "playing", label: "Start playing", activeLabel: "Already playing" },
  },
  stats: {
    summary: [
      { kind: "count", label: "Total games" },
      { kind: "statusCount", status: "played", label: "Played", accent: true },
      { kind: "statusCount", status: "playing", label: "Playing", accent: true },
      { kind: "statusCount", status: "backlog", label: "Backlog" },
      { kind: "sum", field: "hours", label: "Hours tracked" },
      { kind: "avg", field: "score", label: "Avg score" },
      { kind: "boolCount", field: "owned", label: "Owned" },
      { kind: "completion", status: "played", label: "Completion", accent: true },
      // HowLongToBeat hours still ahead in the backlog.
      { kind: "sum", field: "hltb", match: { field: "status", eq: "backlog" }, label: "Backlog hours" },
      // Hours played against HLTB across games with both: "+12%" is slower than average.
      { kind: "ratio", field: "hours", over: "hltb", label: "Pace vs HLTB" },
      // What each hour cost, over games actually paid for.
      { kind: "perUnit", field: "price", per: "hours", money: true, match: { field: "source", notIn: NOT_PAID }, label: "Cost / hour" },
    ],
    // A quick look; the rest is on the Stats tab.
    strip: [
      { kind: "count", label: "games" },
      { kind: "statusCount", status: "playing", label: "playing", accent: true },
      { kind: "statusCount", status: "backlog", label: "backlog" },
      { kind: "completion", status: "played", label: "done" },
      { kind: "avg", field: "score", label: "avg score" },
      { kind: "sum", field: "hltb", match: { field: "status", eq: "backlog" }, label: "backlog hrs" },
      // Only once prices are filled in.
      {
        kind: "moneySum",
        field: "price",
        match: { field: "source", notIn: NOT_PAID },
        label: "spent",
        color: "var(--accent)",
        hideWhenZero: true,
      },
    ],
    left: [
      {
        kind: "barList",
        title: "Highest rated",
        field: "score",
        dir: "desc",
        top: 3,
        podium: true,
        barColor: "var(--accent)",
        valColor: "var(--accent)",
        scale: 10,
      },
      {
        kind: "barList",
        title: "Most played · hours",
        field: "hours",
        dir: "desc",
        top: 8,
        barColor: "var(--accent3)",
        valColor: "var(--text2)",
        suffix: "h",
      },
      {
        kind: "deltaList",
        title: "Hours vs HLTB · biggest gaps",
        field: "hours",
        vs: "hltb",
        top: 8,
        suffix: "h",
        barColor: "oklch(0.74 0.1 85)",
        negColor: "var(--accent)",
        negLabel: "finished faster",
        posLabel: "took longer",
        hideWhenEmpty: true,
      },
      {
        kind: "barList",
        title: "Priciest · cost",
        field: "price",
        dir: "desc",
        top: 8,
        barColor: "oklch(0.74 0.1 85)",
        valColor: "oklch(0.8 0.09 85)",
        money2: true,
        hideWhenEmpty: true,
      },
      {
        kind: "ratioList",
        title: "Best value · cost per hour",
        field: "price",
        per: "hours",
        money: true,
        match: { field: "source", notIn: NOT_PAID },
        dir: "asc",
        top: 8,
        suffix: "/h",
        barColor: "oklch(0.74 0.1 85)",
        valColor: "oklch(0.8 0.09 85)",
        hideWhenEmpty: true,
      },
      { kind: "histogram", title: "Score distribution", field: "score", buckets: 10 },
      {
        kind: "tagRating",
        title: "Top tags by rating",
        minCount: 2,
        top: 8,
        barColor: "var(--accent)",
        valColor: "var(--accent)",
        hideWhenEmpty: true,
      },
      {
        kind: "yearGap",
        title: "Played after release",
        from: "releaseDate",
        to: "yearCompleted",
        barColor: "var(--accent4)",
        valColor: "var(--muted)",
        hideWhenEmpty: true,
      },
    ],
    right: [
      {
        kind: "statusDonut",
        title: "Library status",
        center: { status: "played", label: "done" },
        segments: [
          { status: "played", color: "var(--accent3)", legendColor: "var(--accent3)" },
          { status: "playing", color: "var(--accent)", legendColor: "var(--accent)" },
          { status: "backlog", color: "var(--we)", legendColor: "var(--wk)" },
        ],
      },
      {
        kind: "ageList",
        title: "Longest in backlog",
        field: "purchaseDate",
        match: { field: "status", eq: "backlog" },
        top: 6,
        barColor: "oklch(0.66 0.13 25)",
        valColor: "var(--text2)",
        hideWhenEmpty: true,
      },
      {
        kind: "moneyDonut",
        title: "Spending",
        field: "price",
        groups: [
          {
            label: "Bought",
            match: { field: "source", notIn: NOT_PAID },
            color: "oklch(0.74 0.1 85)",
          },
          {
            label: "Pirated",
            match: { field: "source", eq: "Pirated" },
            color: "oklch(0.66 0.13 25)",
          },
          {
            label: "Game Pass",
            match: { field: "source", eq: "Game Pass" },
            color: "oklch(0.68 0.14 155)",
          },
          {
            label: "Gift",
            match: { field: "source", eq: "Gift" },
            color: "oklch(0.66 0.13 320)",
          },
          {
            label: "Family Sharing",
            match: { field: "source", eq: "Family Sharing" },
            color: "oklch(0.68 0.12 250)",
          },
          {
            label: "Free",
            match: { field: "source", eq: "Free" },
            color: "oklch(0.72 0.09 200)",
          },
        ],
        // The ring shows every game's price; the center only what was paid.
        centerMatch: { field: "source", notIn: NOT_PAID },
        // Spending by the year it happened; games without a purchase date use the year completed.
        yearFilter: "purchaseDate",
        yearFallback: "yearCompleted",
      },
      {
        kind: "trend",
        title: "Spending by year",
        dateField: "purchaseDate",
        fallbackField: "yearCompleted",
        match: { field: "source", notIn: NOT_PAID },
        period: "year",
        months: 10,
        barColor: "oklch(0.74 0.1 85)",
        hideWhenEmpty: true,
      },
      {
        kind: "barList",
        title: "Top tags",
        field: "#tags",
        top: 8,
        barColor: "var(--accent)",
        barOpacity: ".85",
        valColor: "var(--muted)",
        compact: true,
      },
      {
        kind: "barList",
        title: "Platforms",
        field: "#platform",
        top: 6,
        barColor: "var(--accent4)",
        valColor: "var(--muted)",
        compact: true,
      },
      {
        kind: "tagRating",
        title: "Platforms by rating",
        tag: "platform",
        top: 6,
        barColor: "var(--accent4)",
        valColor: "var(--accent)",
        hideWhenEmpty: true,
      },
      { kind: "byYear", title: "Completed by year", field: "yearCompleted" },
    ],
    shareModules: [
      { key: "summary", label: "Overview", default: true },
      { key: "topRated", label: "Highest rated", default: true },
      { key: "mostPlayed", label: "Most played", default: false },
      { key: "scoreDist", label: "Score distribution", default: false },
      { key: "status", label: "Library status", default: true },
      { key: "spending", label: "Spending", default: false },
      { key: "topTags", label: "Top tags", default: false },
      { key: "topTagsRated", label: "Top tags by rating", default: false },
      { key: "platforms", label: "Platforms", default: false },
      { key: "byYear", label: "Completed by year", default: false },
    ],
    shareYearField: "yearCompleted",
    // 10× the HLTB time, over 1000h played, or an HLTB time over 300h.
    suspect: { field: "hours", vs: "hltb", times: 10, max: 1000, vsMax: 300, label: "Their hours look off (10× HLTB or more, or an unusually large number)" },
  },
};
