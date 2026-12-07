import type {
  CompetitionStandingRowDto,
  CompetitionTieBreak,
} from "@leaguekick/contracts";

export type EngineTeam = {
  id: string;
  name: string;
  seed?: number | null;
};

export type EngineResult = {
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
};

export type PointsConfig = {
  win: number;
  draw: number;
  loss: number;
};

export type RoundRobinFixture = {
  roundNumber: number;
  slotNumber: number;
  homeTeamId: string;
  awayTeamId: string;
};

export type KnockoutPlanMatch = {
  key: string;
  roundNumber: number;
  slotNumber: number;
  homeTeamId: string | null;
  awayTeamId: string | null;
  nextKey: string | null;
  nextSide: "HOME" | "AWAY" | null;
};

export function generateRoundRobin(teamIds: string[]): RoundRobinFixture[] {
  if (teamIds.length < 2) return [];
  if(new Set(teamIds).size!==teamIds.length)throw new Error("DUPLICATE_FIXTURE_TEAM");
  const slots = [...teamIds];
  if (slots.length % 2 === 1) slots.push("__BYE__");

  const fixtures: RoundRobinFixture[] = [];
  const rounds = slots.length - 1;

  for (let round = 0; round < rounds; round += 1) {
    let slotNumber = 1;
    for (let i = 0; i < slots.length / 2; i += 1) {
      const a = slots[i]!;
      const b = slots[slots.length - 1 - i]!;
      if (a !== "__BYE__" && b !== "__BYE__") {
        const swap = (round + i) % 2 === 1;
        fixtures.push({
          roundNumber: round + 1,
          slotNumber,
          homeTeamId: swap ? b : a,
          awayTeamId: swap ? a : b,
        });
        slotNumber += 1;
      }
    }
    const fixed = slots[0]!;
    const rotating = slots.slice(1);
    rotating.unshift(rotating.pop()!);
    slots.splice(0, slots.length, fixed, ...rotating);
  }

  return fixtures;
}

function nextPowerOfTwo(value: number) {
  let result = 1;
  while (result < value) result *= 2;
  return result;
}

function seededBracketOrder(size: number) {
  if (size < 2) return [1];
  let order = [1, 2];
  while (order.length < size) {
    const nextSize = order.length * 2;
    order = order.flatMap((seed) => [seed, nextSize + 1 - seed]);
  }
  return order;
}

export function generateKnockoutPlan(teams: EngineTeam[]): KnockoutPlanMatch[] {
  if (teams.length < 2) return [];

  if(new Set(teams.map(team=>team.id)).size!==teams.length)throw new Error("DUPLICATE_FIXTURE_TEAM");
  const ordered = [...teams].sort((a, b) => {
    const seedA = a.seed ?? Number.MAX_SAFE_INTEGER;
    const seedB = b.seed ?? Number.MAX_SAFE_INTEGER;
    return seedA - seedB || a.id.localeCompare(b.id);
  });

  const bracketSize = nextPowerOfTwo(ordered.length);
  const slots = seededBracketOrder(bracketSize)
    .map((seed) => ordered[seed - 1]?.id ?? null);
  const matches = new Map<string, KnockoutPlanMatch>();

  type Source = { teamId: string | null; matchKey: string | null };

  function build(entries: Array<string | null>, roundNumber: number, slotNumber: number): Source {
    if (entries.length === 1) {
      return { teamId: entries[0] ?? null, matchKey: null };
    }

    const half = entries.length / 2;
    const left = build(entries.slice(0, half), roundNumber + 1, slotNumber * 2 - 1);
    const right = build(entries.slice(half), roundNumber + 1, slotNumber * 2);

    const leftExists = Boolean(left.teamId || left.matchKey);
    const rightExists = Boolean(right.teamId || right.matchKey);
    if (!leftExists) return right;
    if (!rightExists) return left;

    const key = `r${roundNumber}s${slotNumber}`;
    matches.set(key, {
      key,
      roundNumber,
      slotNumber,
      homeTeamId: left.teamId,
      awayTeamId: right.teamId,
      nextKey: null,
      nextSide: null,
    });

    if (left.matchKey) {
      const child = matches.get(left.matchKey)!;
      child.nextKey = key;
      child.nextSide = "HOME";
    }
    if (right.matchKey) {
      const child = matches.get(right.matchKey)!;
      child.nextKey = key;
      child.nextSide = "AWAY";
    }

    return { teamId: null, matchKey: key };
  }

  build(slots, 1, 1);

  return [...matches.values()].sort((a, b) =>
    b.roundNumber - a.roundNumber || a.slotNumber - b.slotNumber
  );
}

export function assignGroups(teams: EngineTeam[], groupCount: number): Map<number, EngineTeam[]> {
  if (groupCount < 1) throw new Error("GROUP_COUNT_REQUIRED");
  const ordered = [...teams].sort((a, b) => {
    const seedA = a.seed ?? Number.MAX_SAFE_INTEGER;
    const seedB = b.seed ?? Number.MAX_SAFE_INTEGER;
    return seedA - seedB || a.id.localeCompare(b.id);
  });

  const groups = new Map<number, EngineTeam[]>();
  for (let index = 0; index < groupCount; index += 1) groups.set(index, []);

  ordered.forEach((team, index) => {
    const row = Math.floor(index / groupCount);
    const withinRow = index % groupCount;
    const groupIndex = row % 2 === 0 ? withinRow : groupCount - 1 - withinRow;
    groups.get(groupIndex)!.push(team);
  });

  return groups;
}

export function calculateStandings(
  teams: EngineTeam[],
  results: EngineResult[],
  points: PointsConfig,
  tieBreakOrder: CompetitionTieBreak[],
): CompetitionStandingRowDto[] {
  const rows = new Map<string, CompetitionStandingRowDto>();

  teams.forEach((team) => {
    rows.set(team.id, {
      position: 0,
      teamId: team.id,
      teamName: team.name,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 0,
    });
  });

  const validResults=results.filter(result=>result.homeTeamId!==result.awayTeamId&&rows.has(result.homeTeamId)&&rows.has(result.awayTeamId)&&
    Number.isInteger(result.homeScore)&&result.homeScore>=0&&Number.isInteger(result.awayScore)&&result.awayScore>=0);
  for (const result of validResults) {
    const home = rows.get(result.homeTeamId);
    const away = rows.get(result.awayTeamId);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.goalsFor += result.homeScore;
    home.goalsAgainst += result.awayScore;
    away.goalsFor += result.awayScore;
    away.goalsAgainst += result.homeScore;

    if (result.homeScore > result.awayScore) {
      home.wins += 1;
      away.losses += 1;
      home.points += points.win;
      away.points += points.loss;
    } else if (result.awayScore > result.homeScore) {
      away.wins += 1;
      home.losses += 1;
      away.points += points.win;
      home.points += points.loss;
    } else {
      home.draws += 1;
      away.draws += 1;
      home.points += points.draw;
      away.points += points.draw;
    }
  }

  for (const row of rows.values()) {
    row.goalDifference = row.goalsFor - row.goalsAgainst;
  }

  const byId = new Map(teams.map((team) => [team.id, team]));
  // Apply each criterion to entire tied cohorts. Pairwise head-to-head
  // comparisons are not transitive (A beats B, B beats C, C beats A).
  // A mini-table gives one stable ranking per tied cohort.
  function rank(cohort:CompetitionStandingRowDto[],index:number):CompetitionStandingRowDto[]{
    if(cohort.length<2)return cohort;
    const criterion=tieBreakOrder[index];
    if(!criterion)return [...cohort].sort((a,b)=>a.teamId.localeCompare(b.teamId));
    const mini=new Map(cohort.map(row=>[row.teamId,{points:0,gd:0}]));
    if(criterion==="HEAD_TO_HEAD")for(const result of validResults){
      const home=mini.get(result.homeTeamId),away=mini.get(result.awayTeamId);
      if(!home||!away)continue;
      home.gd+=result.homeScore-result.awayScore;away.gd+=result.awayScore-result.homeScore;
      if(result.homeScore>result.awayScore){home.points+=points.win;away.points+=points.loss;}
      else if(result.awayScore>result.homeScore){away.points+=points.win;home.points+=points.loss;}
      else{home.points+=points.draw;away.points+=points.draw;}
    }
    const value=(row:CompetitionStandingRowDto):[number,number]=>{
      if(criterion==="POINTS")return [row.points,0];
      if(criterion==="GOAL_DIFFERENCE")return [row.goalDifference,0];
      if(criterion==="GOALS_FOR")return [row.goalsFor,0];
      if(criterion==="HEAD_TO_HEAD"){const m=mini.get(row.teamId)!;return [m.points,m.gd];}
      return [-(byId.get(row.teamId)?.seed??Number.MAX_SAFE_INTEGER),0];
    };
    const ordered=[...cohort].sort((a,b)=>{const x=value(a),y=value(b);return y[0]-x[0]||y[1]-x[1]||a.teamId.localeCompare(b.teamId);});
    const groups:CompetitionStandingRowDto[][]=[];
    for(const row of ordered){
      const group=groups[groups.length-1];const key=value(row);
      if(group){const previous=value(group[0]!);if(previous[0]===key[0]&&previous[1]===key[1]){group.push(row);continue;}}
      groups.push([row]);
    }
    return groups.flatMap(group=>rank(group,index+1));
  }
  const sorted=rank([...rows.values()],0);

  return sorted.map((row, index) => ({ ...row, position: index + 1 }));
}

export function qualifiedTeams(
  groupStandings: Map<string, CompetitionStandingRowDto[]>,
  qualifiersPerGroup: number,
): string[] {
  return [...groupStandings.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, rows]) => [...rows].sort((a,b)=>a.position-b.position||a.teamId.localeCompare(b.teamId)).slice(0, qualifiersPerGroup).map((row) => row.teamId));
}
