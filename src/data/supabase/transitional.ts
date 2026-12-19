/**
 * Every TRANSITIONAL path of the data layer: what runs while the 2.0 object is missing, whether
 * it still sends the player's id (review finding D2 — these must all be gone before the
 * lock-down migration b20), and the 2.0 replacement the capability check switches to.
 * Kept as data so the list in reports and the code cannot drift (see services.test.ts).
 */
export interface TransitionalPath {
  method: string;
  /** Capability name used with `Capabilities.prefer` / `has`. */
  capability: string;
  transitional: string;
  /** The 1.x call takes the player's id as a parameter or row value (not just a filter). */
  sendsUserId: boolean;
  replacement: string;
}

export const TRANSITIONAL_PATHS: readonly TransitionalPath[] = [
  { method: 'auth.checkUsername', capability: 'rpc.check_username', transitional: 'profiles ilike (public read)', sendsUserId: false, replacement: 'check_username(p_username)' },
  { method: 'auth.acceptLegal', capability: 'rpc.accept_terms', transitional: 'user_metadata.legal only (user-editable)', sendsUserId: false, replacement: 'accept_terms(…) → legal_acceptances (+ metadata copy)' },
  { method: 'profile.getMyAccount', capability: 'rpc.ensure_my_profile', transitional: 'profiles/player_currency reads; create_profile(user_id, …) + Starter Deck table writes when the profile is missing', sendsUserId: true, replacement: 'ensure_my_profile()' },
  { method: 'profile.getMatchHistory', capability: 'rpc.get_my_match_history', transitional: 'game_history read (PvP only, no rank / gold / reward fields)', sendsUserId: false, replacement: 'get_my_match_history(p_page, p_size)' },
  { method: 'profile.getMatchHistory (1.x read)', capability: 'column.game_history.end_reason', transitional: 'game_history without end_reason/turns', sendsUserId: false, replacement: 'same query + end_reason, turns (a60)' },
  { method: 'profile.setHero', capability: 'rpc.set_hero', transitional: 'profiles.update({hero_id}) on own row', sendsUserId: false, replacement: 'set_hero(p_hero_id)' },
  { method: 'profile.setUsername', capability: 'rpc.set_username', transitional: 'none (reports "not available yet")', sendsUserId: false, replacement: 'set_username(p_username)' },
  { method: 'decks.saveDeck', capability: 'rpc.save_deck', transitional: 'decks.insert({user_id}) + deck_cards.insert + activate + delete old (client-validated)', sendsUserId: true, replacement: 'save_deck(p_deck_id, p_name, p_cards, p_make_active)' },
  { method: 'decks.deleteDeck', capability: 'rpc.delete_deck', transitional: 'activate replacement / Starter Deck, then decks.delete', sendsUserId: true, replacement: 'delete_deck(p_deck_id)' },
  { method: 'decks.setActiveDeck', capability: 'rpc.set_active_deck', transitional: 'decks.update({is_active}) (single statement, trigger clears others)', sendsUserId: false, replacement: 'set_active_deck(p_deck_id)' },
  { method: 'store.buyPack', capability: 'rpc.buy_pack', transitional: 'purchase_card_pack(p_pack_id, p_user_id) + owned/gold reads', sendsUserId: true, replacement: 'buy_pack(p_pack_id)' },
  { method: 'challenges.getMyChallenges', capability: 'rpc.get_my_challenges', transitional: 'get_player_challenges(p_player_id)', sendsUserId: true, replacement: 'get_my_challenges()' },
  { method: 'challenges.accept', capability: 'rpc.accept_challenge', transitional: 'player_challenges.insert({player_id})', sendsUserId: true, replacement: 'accept_challenge(p_challenge_id)' },
  { method: 'challenges.claim', capability: 'rpc.claim_challenge', transitional: 'conditional player_challenges.update (claim lock) + award_challenge_completion(p_player_id, …) + delete unlimited row', sendsUserId: true, replacement: 'claim_challenge(p_challenge_id)' },
  { method: 'leaderboard.getLeaderboard', capability: 'view.leaderboard', transitional: 'profiles table; win rate ordered in the client over every player with ≥ 10 games; no own row (`me` null)', sendsUserId: false, replacement: 'view leaderboard (a70) with server positions and the own row' },
  { method: 'leaderboard.getLeaderboard (1.x fallback)', capability: 'column.profiles.draws', transitional: 'profiles without draws', sendsUserId: false, replacement: 'profiles.draws (a10)' },
  { method: 'cosmetics.getMyCardBacks', capability: 'rpc.get_my_card_backs', transitional: 'default back only', sendsUserId: false, replacement: 'get_my_card_backs()' },
  { method: 'cosmetics.equipCardBack', capability: 'rpc.equip_card_back', transitional: 'no-op for the default back (2.0 path always tried first)', sendsUserId: false, replacement: 'equip_card_back(p_card_back_id)' },
  { method: 'cosmetics.buyCardBack', capability: 'rpc.buy_card_back', transitional: 'none (reports "not available yet"; 2.0 path always tried first)', sendsUserId: false, replacement: 'buy_card_back(p_card_back_id)' },
];
