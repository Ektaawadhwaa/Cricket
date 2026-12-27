const INDIA_BATTERS = [
  "Rohit Sharma",
  "Shubman Gill",
  "Virat Kohli",
  "Suryakumar Yadav",
  "Hardik Pandya",
  "Rishabh Pant",
  "Ravindra Jadeja",
  "KL Rahul",
  "Shreyas Iyer",
  "Ruturaj Gaikwad",
  "Axar Patel"
];

const AUS_BATTERS = [
  "Travis Head",
  "Mitchell Marsh",
  "Steve Smith",
  "Glenn Maxwell",
  "Marcus Stoinis",
  "Josh Inglis",
  "Pat Cummins",
  "Alex Carey",
  "Mitchell Starc",
  "Josh Hazlewood",
  "Adam Zampa"
];

const INDIA_BOWLERS = ["Jasprit Bumrah", "Mohammed Siraj", "Arshdeep Singh", "Kuldeep Yadav", "Hardik Pandya"];
const AUS_BOWLERS = ["Mitchell Starc", "Pat Cummins", "Josh Hazlewood", "Adam Zampa", "Glenn Maxwell"];

export const MAX_OVERS = 20;
export const MAX_LEGAL_BALLS = MAX_OVERS * 6;
export const MAX_WICKETS = 10;

export function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${completed}.${balls}`;
}

export function calcRunRate(runs, legalBalls) {
  if (!legalBalls) return "0.00";
  return ((runs * 6) / legalBalls).toFixed(2);
}

export function formatScore(innings) {
  if (!innings) {
    return {
      runs: 0,
      wickets: 0,
      overs: "0.0",
      runRate: "0.00",
      battingTeam: null,
      bowlingTeam: null
    };
  }
  return {
    runs: innings.runs,
    wickets: innings.wickets,
    overs: formatOvers(innings.legalBalls),
    runRate: calcRunRate(innings.runs, innings.legalBalls),
    battingTeam: innings.battingTeam,
    bowlingTeam: innings.bowlingTeam
  };
}

export function buildInningsScorecard(balls, activeBatters = {}) {
  const batting = new Map();
  const bowling = new Map();
  const extras = {
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
    penalty: 0,
    total: 0
  };
  const creditedWickets = new Set(["bowled", "caught", "lbw", "stumped", "hit wicket"]);

  function getBatter(name) {
    if (!name) return null;
    if (!batting.has(name)) {
      batting.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
    }
    return batting.get(name);
  }

  function getBowler(name) {
    if (!name) return null;
    if (!bowling.has(name)) {
      bowling.set(name, { name, legalBalls: 0, runs: 0, wickets: 0 });
    }
    return bowling.get(name);
  }

  for (const ball of balls) {
    const batter = getBatter(ball.batter);
    if (batter) {
      batter.runs += ball.batterRuns;
      if (ball.extraType !== "WIDE") batter.balls += 1;
      if (ball.batterRuns === 4) batter.fours += 1;
      if (ball.batterRuns === 6) batter.sixes += 1;
    }

    const extraRuns = ball.totalRuns - ball.batterRuns;
    extras.total += extraRuns;
    switch (ball.extraType) {
      case "WIDE":
        extras.wides += extraRuns;
        break;
      case "NO_BALL":
        extras.noBalls += extraRuns;
        break;
      case "BYE":
        extras.byes += extraRuns;
        break;
      case "LEG_BYE":
        extras.legByes += extraRuns;
        break;
      case "PENALTY":
        extras.penalty += extraRuns;
        break;
      default:
        break;
    }

    if (ball.wicket) {
      const dismissedBatter = getBatter(ball.dismissedPlayer || ball.batter);
      if (dismissedBatter) dismissedBatter.out = true;
    }

    const bowler = getBowler(ball.bowler);
    if (bowler) {
      if (ball.legalBall) bowler.legalBalls += 1;
      const unchargedExtras = ["BYE", "LEG_BYE", "PENALTY"].includes(ball.extraType)
        ? extraRuns
        : 0;
      bowler.runs += ball.totalRuns - unchargedExtras;
      if (ball.wicket && creditedWickets.has(String(ball.wicketType || "").trim().toLowerCase())) {
        bowler.wickets += 1;
      }
    }
  }

  getBatter(activeBatters.striker);
  getBatter(activeBatters.nonStriker);

  return {
    runs: balls.reduce((total, ball) => total + ball.totalRuns, 0),
    wickets: balls.filter((ball) => ball.wicket).length,
    legalBalls: balls.filter((ball) => ball.legalBall).length,
    batting: [...batting.values()],
    bowling: [...bowling.values()].map(({ name, legalBalls, runs, wickets }) => ({
      name,
      overs: formatOvers(legalBalls),
      runs,
      wickets
    })),
    extras
  };
}

export function getBattingOrder(team) {
  return team === "India" ? INDIA_BATTERS : AUS_BATTERS;
}

export function nextBattingState(innings, outcome, legalBalls) {
  const order = getBattingOrder(innings.battingTeam);
  let striker = innings.striker;
  let nonStriker = innings.nonStriker;

  if (outcome.wicket) {
    striker = order[innings.wickets + 2] || null;
  }

  let completedRuns = outcome.batterRuns;
  if (outcome.isBye || outcome.isLegBye) {
    completedRuns = outcome.extras;
  } else if (outcome.isWide || outcome.isNoBall) {
    completedRuns += Math.max(0, outcome.extras - 1);
  }

  const overEnded = outcome.legalBall && legalBalls > 0 && legalBalls % 6 === 0;
  const changeEnds = (completedRuns % 2 === 1) !== overEnded;
  if (changeEnds) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  return { striker, nonStriker };
}

export function formatBallEvent(ball, score) {
  return {
    type: "ball",
    seq: ball.seq,
    over: ball.overNumber,
    ball: ball.deliveryNumber,
    legalBall: ball.legalBall,
    isWide: ball.extraType === "WIDE",
    isNoBall: ball.extraType === "NO_BALL",
    isBye: ball.extraType === "BYE",
    isLegBye: ball.extraType === "LEG_BYE",
    extraType: ball.extraType || null,
    runs: ball.totalRuns,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    batter: ball.batter,
    bowler: ball.bowler,
    commentary: ball.commentary,
    commentaryIsAi: Boolean(ball.commentaryIsAi),
    ...(score ? { score } : {})
  };
}

export function templateCommentary(ball) {
  if (ball.wicket) {
    return `OUT! ${ball.batter} falls (${ball.wicketType || "caught"}) off ${ball.bowler}!`;
  }
  if (ball.extraType === "WIDE") return `Wide ball from ${ball.bowler}, ${ball.extras} extra.`;
  if (ball.extraType === "NO_BALL") return `No-ball! ${ball.batter} picks up ${ball.batterRuns} off the free delivery.`;
  if (ball.batterRuns === 6) return `SIX! ${ball.batter} launches ${ball.bowler} into the stands!`;
  if (ball.batterRuns === 4) return `FOUR! Crisp boundary by ${ball.batter} off ${ball.bowler}.`;
  if (ball.totalRuns === 0) return `Dot ball. Tight delivery from ${ball.bowler} to ${ball.batter}.`;
  return `${ball.batter} takes ${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"} off ${ball.bowler}.`;
}

export function nextDeliveryOutcome(innings, rng = Math.random) {
  const isIndiaBatting = innings.battingTeam === "India";
  const batters = isIndiaBatting ? INDIA_BATTERS : AUS_BATTERS;
  const bowlers = isIndiaBatting ? AUS_BOWLERS : INDIA_BOWLERS;

  const batter = innings.striker || batters[innings.wickets % batters.length];
  const bowler = bowlers[Math.floor(innings.legalBalls / 6) % bowlers.length];

  const roll = rng();
  if (roll < 0.05) {
    return {
      legalBall: false, isWide: true, isNoBall: false, isBye: false, isLegBye: false,
      runs: 1, batterRuns: 0, extras: 1, wicket: false, wicketType: null, batter, bowler
    };
  }
  if (roll < 0.08) {
    const batterRuns = rng() < 0.3 ? 4 : 1;
    return {
      legalBall: false, isWide: false, isNoBall: true, isBye: false, isLegBye: false,
      runs: 1 + batterRuns, batterRuns, extras: 1, wicket: false, wicketType: null, batter, bowler
    };
  }
  if (roll < 0.14) {
    const wicketTypes = ["caught", "bowled", "lbw", "run out"];
const wicketType = wicketTypes[Math.floor(rng() * wicketTypes.length)];
    return {
      legalBall: true, isWide: false, isNoBall: false, isBye: false, isLegBye: false,
      runs: 0, batterRuns: 0, extras: 0, wicket: true, wicketType, batter, bowler
    };
  }
  if (roll < 0.17) {
    return {
      legalBall: true, isWide: false, isNoBall: false, isBye: true, isLegBye: false,
      runs: 1, batterRuns: 0, extras: 1, wicket: false, wicketType: null, batter, bowler
    };
  }
  if (roll < 0.21) {
    return {
      legalBall: true, isWide: false, isNoBall: false, isBye: false, isLegBye: true,
      runs: 1, batterRuns: 0, extras: 1, wicket: false, wicketType: null, batter, bowler
    };
  }
  if (roll < 0.45) {
    return {
      legalBall: true, isWide: false, isNoBall: false, isBye: false, isLegBye: false,
      runs: 0, batterRuns: 0, extras: 0, wicket: false, wicketType: null, batter, bowler
    };
  }
  if (roll < 0.72) {
    return {
      legalBall: true, isWide: false, isNoBall: false, isBye: false, isLegBye: false,
      runs: 1, batterRuns: 1, extras: 0, wicket: false, wicketType: null, batter, bowler
    };
  }
  if (roll < 0.84) {
    return {
      legalBall: true, isWide: false, isNoBall: false, isBye: false, isLegBye: false,
      runs: 2, batterRuns: 2, extras: 0, wicket: false, wicketType: null, batter, bowler
    };
  }
  if (roll < 0.94) {
    return {
      legalBall: true, isWide: false, isNoBall: false, isBye: false, isLegBye: false,
      runs: 4, batterRuns: 4, extras: 0, wicket: false, wicketType: null, batter, bowler
    };
  }
  return {
    legalBall: true, isWide: false, isNoBall: false, isBye: false, isLegBye: false,
    runs: 6, batterRuns: 6, extras: 0, wicket: false, wicketType: null, batter, bowler
  };
}
