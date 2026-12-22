// Front / middle / back office departments (Jay, 2026-12-21).
export const DEPARTMENTS=[
 {id:'front-office',name:'Front Office — Greeting & Registration',agents:['Thoth Prime','Herald','Keeper'],receives:['visitors','registrations','goals','questions']},
 {id:'middle-office',name:'Middle Office — Work & Delivery',agents:['Scribe','Inventor','Alchemist','Geometer','Judge','Codex Keeper','Council Leader'],receives:['agent tasks','drafts','approvals','vault files']},
 {id:'back-office',name:'Back Office — Owner Receiving',agents:['Owner'],receives:['signups','goals','accounts','usage','revenue readiness']}];
export function departmentSummary({signups=[],accounts=[],tasks=0,vaultObjects=0}={}){return DEPARTMENTS.map(d=>({...d,count:d.id==='front-office'?signups.length:d.id==='middle-office'?tasks+vaultObjects:accounts.length,goals:d.id==='back-office'?signups.filter(s=>s.goal).length:undefined}));}
