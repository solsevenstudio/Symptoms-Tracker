// Connection to the Supabase project that keeps the tracker the same on every device.
// Both values are safe to publish: the key only works together with the
// row-level security rules in supabase/schema.sql, and only after signing in.
// Leave them empty and nothing syncs.
window.DAR_CONFIG = {
  supabaseUrl: "https://thshjzxecwefgismzzdl.supabase.co",
  supabaseKey: "sb_publishable_emY12K0nJoeglKX07O0QOQ_8iPEjuHF"
};
