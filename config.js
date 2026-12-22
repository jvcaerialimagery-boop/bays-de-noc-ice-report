// ============================================================
// Bays De Noc Ice Report — settings
// ============================================================
// 1. Paste your free Supabase project's URL and "anon public" key below
//    (Supabase dashboard > Project Settings > API). The anon key is meant
//    to be public; the database rules in setup.sql keep it safe.
// 2. Leave them blank to run in preview mode (reports stay on one phone).
window.ICE_CONFIG = {
  SUPABASE_URL: "https://lplyhfukrmdlkbbvbzca.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_no-d6aOba0tRxIldzyYTlw_r1XdxLMN",

  // Each bay gets its own tab and its own map view.
  BAYS: {
    little: {
      name: "Little Bay De Noc",
      // Map is locked to this box: [[south, west], [north, east]]
      bounds: [[45.70, -87.10], [45.935, -86.93]],
      label: [45.80, -86.995],
      // Launch locations from Michigan DNR / Outdoor Michigan boat launch records (outdoormichigan.org, CC0).
      access: [
        { id: "rapid",     name: "Rapid River Mouth",           lat: 45.91464, lng: -86.96549 },
        { id: "redgate",   name: "Red Gate (Days River access, Bayshore Dr)", lat: 45.89807, lng: -86.98872 },
        { id: "yellowgate", name: "Yellow Gate (Bayshore Dr, near Kipling)", lat: 45.88562, lng: -86.99570 },
        { id: "kipling",   name: "Kipling",                     lat: 45.86334, lng: -87.01822 },
        { id: "hunters",   name: "Hunters Point",               lat: 45.84489, lng: -86.97610 },
        { id: "saunders",  name: "Saunders Point",              lat: 45.84750, lng: -86.99950 },
        { id: "gladstone", name: "Gladstone Marina",            lat: 45.83895, lng: -87.01966 },
        { id: "marble",    name: "Lake Shore Dr at Marble Ave", lat: 45.83670, lng: -87.03300 },
        { id: "escriver",  name: "Escanaba River Mouth",        lat: 45.77807, lng: -87.06436 },
        { id: "ludington", name: "Escanaba (Ludington Park)",   lat: 45.74138, lng: -87.04457 },
        { id: "stonington",name: "Stonington",                  lat: 45.72379, lng: -86.98060 }
      ]
    },
    big: {
      name: "Big Bay De Noc",
      bounds: [[45.68, -86.82], [45.92, -86.53]],
      label: [45.78, -86.68],
      access: [
        { id: "fishdam",  name: "Little Fishdam River Mouth", lat: 45.90070, lng: -86.56708 },
        { id: "bigriver", name: "Big River Mouth",            lat: 45.83209, lng: -86.78637 },
        { id: "nahma",    name: "Nahma",                      lat: 45.83843, lng: -86.66238 },
        { id: "garden",   name: "Garden Bay",                 lat: 45.77248, lng: -86.57409 },
        { id: "fayette",  name: "Fayette State Park",         lat: 45.71005, lng: -86.66728 }
      ]
    }
  }
};
