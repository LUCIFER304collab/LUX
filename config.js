// LUX directory settings.
// Paste your two Supabase values here (Supabase > Project Settings > API).
// The "anon public" key is meant to be public; never paste the "service_role" key.
window.LUX_CONFIG = {
  SUPABASE_URL:"https://tyuvenuksdvizgnsigcg.supabase.co",       // looks like https://abcdefgh.supabase.co
  SUPABASE_ANON_KEY: "sb_publishable_ZoUUlAaCGMeatAdB2BIbuw_gC-efXBe",  // a long key that starts with eyJ...

  // Premium: leave empty until payments are set up (see GO-LIVE.md, "Turning on Premium").
  // When it's empty, the Upgrade button says "Coming soon" and nothing can be bought.
  PREMIUM_CHECKOUT_URL: "",
  PREMIUM_PRICE_TEXT: "$25 a month"   // shown on the Premium page; change it here
};

document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('script'); s.src = 'legal.js?v=4'; document.body.append(s); });
