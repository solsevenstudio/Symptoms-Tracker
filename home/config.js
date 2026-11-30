// Where the home page reads from. It only ever reads.
// Both keys are safe to publish: each works only together with that database's
// row-level security rules, and only after signing in.
window.DAR_CONFIG = {
  // Personal database: daily log, time tracker, Follow The Bear.
  supabaseUrl: "https://thshjzxecwefgismzzdl.supabase.co",
  supabaseKey: "sb_publishable_emY12K0nJoeglKX07O0QOQ_8iPEjuHF",
  // Beartown Race HQ database, a separate project with its own sign-in.
  hqUrl: "https://vzrofkzrewendaojlpxk.supabase.co",
  hqKey: "sb_publishable_2MnzWASzNZdmMLqKxtIOOA_Ad8WblE2",
  links: {
    log: "../next/",
    time: "../time/",
    bear: "https://follow-the-bear-training.vercel.app",
    hq: "https://beartown-race-hq.vercel.app"
  }
};
