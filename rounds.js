// Each row of five is repeated twice, matching the original paper scorecard.
window.DiceRounds = Object.freeze([
 ...Array.from({length:6},(_,i)=>Array(5).fill(i+1)),
 ...[6,5,4,3,2].flatMap(n=>Array.from({length:5},(_,i)=>Array.from({length:5},(_,j)=>j<4-i?n:n-1)))
].map(row=>Object.freeze([...row,...row])));
