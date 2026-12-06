// クラウド同期（Supabase）の接続先。
// Supabase の Project Settings → API Keys（または Connect）に出ている値。
// ここに入れるキーは「公開用（publishable）」のもの。公開しても、データはログインした本人しか読めない設定にしてある。
// 空にすると同期機能は表示されず、この端末だけで動く。
window.FG_CONFIG = {
  supabaseUrl: 'https://koblhdbevvklgmdwdmio.supabase.co',
  supabaseKey: 'sb_publishable_UFkDl8YhOT05E7jlUetRHg_XvHSaKJf'
};
