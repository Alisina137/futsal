/** Read-only release probe: never accesses customer rows, migrates or mutates. */
export async function verifyGroupFRelease(query:(sql:string)=>Promise<unknown>):Promise<void>{
    const probes=[
      "select status,published,material_play_started_at,rewards,tie_break_order from competitions limit 0",
      "select status,fee_status,fee_payment_reference,seed,group_id from competition_teams limit 0",
      "select status,venue_id,area_id,referee_user_id,home_team_id,away_team_id,starts_at,ends_at,home_score,away_score,next_match_id from competition_matches limit 0",
      "select status,revision,events,checks,clock,started_at,finished_at,reviewed_at,feedback from referee_match_reports limit 0",
      "select match_id,referee_user_id,status from referee_match_responses limit 0",
      "select accepting_assignments,weekly_availability,exceptions from referee_profiles limit 0",
      "select venue_id,user_id from venue_referees limit 0",
      "select match_id,player_user_id,team_id,goals,yellow_cards,red_cards,player_of_match from player_match_stats limit 0",
      "select team_id,kind,starts_at,ends_at from team_activities limit 0",
      "select from_team_id,to_team_id,proposed_at,status from team_friendly_challenges limit 0",
      "select action,target_id,metadata from audit_logs limit 0",
    ];
    for(const sql of probes)await query(sql);
}
