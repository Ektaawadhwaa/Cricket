/**
 * JSDoc data shapes shared by the frontend.
 *
 * @typedef {"fan"|"admin"} UserRole
 * @typedef {{id:string, name:string, email:string, role:UserRole}} User
 * @typedef {{id:string, teamA:string, teamB:string, status:"LIVE"|"UPCOMING"|"COMPLETED"}} Match
 * @typedef {{runs:number, wickets:number, overs:number|string, runRate:number}} Score
 * @typedef {{seq:number, gameId:string, innings:number, over:number, ball:number,
 * batter:string, bowler:string, runs:number, extra?:string|null, wicket:boolean,
 * commentary?:string, score?:Score}} Ball
 * @typedef {{id:string, name:string, text:string, createdAt:string}} ChatMessage
 * @typedef {{innings:number, over:number, open:boolean, myBucket?:string|null}} Prediction
 * @typedef {{rank:number, userId:string, name:string, points:number}} LeaderboardEntry
 * @typedef {{token:string, user:User}} AuthResponse
 * @typedef {{match:Match, score:Score, lastSeq:number, recentBalls:Ball[],
 * recentChat:ChatMessage[], prediction:Prediction}} MatchDetails
 */