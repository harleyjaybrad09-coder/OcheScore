import React, {useEffect, useMemo, useState} from 'react'
import {NavLink, useNavigate, useParams} from 'react-router-dom'
import {supabase, supabaseConfigured, supabaseReady} from './supabase'
import {LayoutDashboard,Trophy,Users,Monitor,Plus,Search,QrCode,ChevronRight,Check,X,Copy,ExternalLink,Play,RefreshCw,Trash2,ArrowLeft,Wifi,WifiOff,LogOut} from 'lucide-react'
import {QRCodeSVG} from 'qrcode.react'

const token=()=>crypto.randomUUID().replaceAll('-','').slice(0,12)
const initials=(s='')=>s.split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase()
const mapPlayer=p=>({id:p.id,name:p.display_name,nickname:p.nickname||'',seed:p.seed})
const mapMatch=(m,players,boards)=>({id:m.id,round:m.round_name,p1:players.find(p=>p.id===m.player1_id)||null,p2:players.find(p=>p.id===m.player2_id)||null,board:boards.find(b=>b.id===m.board_id)||null,score1:m.score1,score2:m.score2,legs1:m.legs1,legs2:m.legs2,status:m.status,winnerId:m.winner_id,nextMatchId:m.next_match_id,nextSlot:m.next_slot,turnNumber:m.turn_number||1})

export default function App(){
 const [session,setSession]=useState(null),[authLoading,setAuthLoading]=useState(!!supabaseConfigured),[tab,setTab]=useState('overview')
 const [tournaments,setTournaments]=useState([]),[tournament,setTournament]=useState(null),[players,setPlayers]=useState([]),[boards,setBoards]=useState([]),[matches,setMatches]=useState([])
 const [loading,setLoading]=useState(false),[notice,setNotice]=useState(''),[showCreate,setShowCreate]=useState(false),[query,setQuery]=useState('')
 const [newPlayer,setNewPlayer]=useState(''),[nickname,setNickname]=useState(''),[boardCount,setBoardCount]=useState('4'),[busy,setBusy]=useState(false)
 const [authMode,setAuthMode]=useState('signin'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[authError,setAuthError]=useState('')
 const [selectedBoard,setSelectedBoard]=useState(null),[scorerDrafts,setScorerDrafts]=useState({})
 const flash=m=>{setNotice(m);setTimeout(()=>setNotice(''),3500)}
 useEffect(()=>{if(!supabaseConfigured)return;supabase.auth.getSession().then(({data})=>{setSession(data.session);setAuthLoading(false)});const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>{setSession(s);setAuthLoading(false)});return()=>subscription.unsubscribe()},[])
 const loadTournaments=async()=>{const {data,error}=await supabase.from('tournaments').select('*').order('created_at',{ascending:false});if(error)throw error;setTournaments(data||[]);if(!tournament&&data?.length)setTournament(data[0])}
 useEffect(()=>{if(session?.user?.id)loadTournaments().catch(e=>flash(e.message))},[session?.user?.id])
 const loadEvent=async(id)=>{if(!id){setPlayers([]);setBoards([]);setMatches([]);return}setLoading(true);try{
  const [pr,br,mr]=await Promise.all([supabase.from('players').select('*').eq('tournament_id',id).order('created_at'),supabase.from('boards').select('*').eq('tournament_id',id).order('board_number'),supabase.from('matches').select('*').eq('tournament_id',id).order('updated_at')]);
  if(pr.error)throw pr.error;if(br.error)throw br.error;if(mr.error)throw mr.error;
  const ps=(pr.data||[]).map(mapPlayer),bs=br.data||[];setPlayers(ps);setBoards(bs);setMatches((mr.data||[]).map(m=>mapMatch(m,ps,bs)))
 }catch(e){flash('Could not load event: '+e.message)}finally{setLoading(false)}}
 useEffect(()=>{loadEvent(tournament?.id)},[tournament?.id])
 useEffect(()=>{if(!supabaseReady||!tournament?.id)return;const ch=supabase.channel('event-'+tournament.id).on('postgres_changes',{event:'*',schema:'public',table:'matches',filter:`tournament_id=eq.${tournament.id}`},()=>loadEvent(tournament.id)).subscribe();return()=>supabase.removeChannel(ch)},[tournament?.id])
 const createTournament=async(v)=>{const {data,error}=await supabase.from('tournaments').insert({owner_id:session.user.id,name:v.name.trim(),venue:v.venue||null,event_date:v.date||null,format:v.format,starting_score:+v.start,out_mode:v.out,legs_to_play:+v.legs,status:'draft',group_size:v.groupSize}).select().single();if(error)throw error;setTournaments(x=>[data,...x]);setTournament(data);setShowCreate(false);flash('Tournament created')}
 const addPlayer=async(e)=>{e.preventDefault();if(!tournament||!newPlayer.trim())return;setBusy(true);const {data,error}=await supabase.from('players').insert({tournament_id:tournament.id,display_name:newPlayer.trim(),nickname:nickname.trim()||null}).select().single();setBusy(false);if(error){flash(error.message);return}setPlayers(x=>[...x,mapPlayer(data)]);setNewPlayer('');setNickname('');flash('Player added to tournament')}
 const deletePlayer=async(id)=>{if(matches.some(m=>m.p1?.id===id||m.p2?.id===id)){flash('Remove or regenerate the draw before deleting a player in a fixture.');return}const {error}=await supabase.from('players').delete().eq('id',id);if(error)flash(error.message);else setPlayers(x=>x.filter(p=>p.id!==id))}
 const deleteTournament=async(t)=>{
  if(!t)return;
  if(t.status==='completed'){flash('Completed tournaments cannot be deleted from here.');return}
  if(!confirm(`Delete the unfinished tournament "${t.name}"? This will permanently remove its fixtures, scores, players and board assignments.`))return;
  setBusy(true);
  try{
   const {data:fixtureRows,error:fixtureError}=await supabase.from('matches').select('id,status').eq('tournament_id',t.id);
   if(fixtureError)throw fixtureError;
   if(fixtureRows?.length && fixtureRows.every(m=>m.status==='completed')){
    flash('This tournament appears to be completed, so it cannot be deleted.');
    return;
   }
   for(const table of ['matches','boards','players']){
    const {error}=await supabase.from(table).delete().eq('tournament_id',t.id);
    if(error)throw error;
   }
   const {error}=await supabase.from('tournaments').delete().eq('id',t.id);
   if(error)throw error;
   const remaining=tournaments.filter(item=>item.id!==t.id);
   setTournaments(remaining);
   if(tournament?.id===t.id){
    setTournament(remaining[0]||null);
    setTab('overview');
   }
   flash('Unfinished tournament deleted.');
  }catch(e){flash('Could not delete tournament: '+e.message)}
  finally{setBusy(false)}
 }
 const generateDraw=async()=>{
  if(!tournament)return;
  if(players.length<2){flash('Add at least two players first.');return}
  if(matches.length&&!confirm('Replace the existing fixtures and scores?'))return;
  setBusy(true);
  try{
   if(matches.length){const {error}=await supabase.from('matches').delete().eq('tournament_id',tournament.id);if(error)throw error}
   let rows=[];
   const addRoundRobin=(members,label)=>{
    const rotation=[...members];
    if(rotation.length%2)rotation.push(null);
    const rounds=rotation.length-1,half=rotation.length/2;
    for(let r=0;r<rounds;r++){
     for(let k=0;k<half;k++){
      const a=rotation[k],b=rotation[rotation.length-1-k];
      if(!a||!b)continue;
      const flip=(r+k)%2===1,p1=flip?b:a,p2=flip?a:b;
      rows.push({tournament_id:tournament.id,round_name:`${label}Round ${r+1}`,player1_id:p1.id,player2_id:p2.id,score1:+tournament.starting_score,score2:+tournament.starting_score,legs1:0,legs2:0,status:'queued',turn_number:1});
     }
     rotation.splice(1,0,rotation.pop());
    }
   };
   if(tournament.format==='Groups + knockout'){
    const selectedGroupSize=Math.min(8,Math.max(3,Number(tournament.group_size)||4));
    const groupCount=Math.max(1,Math.ceil(players.length/selectedGroupSize));
    const groups=Array.from({length:groupCount},(_,i)=>({name:String.fromCharCode(65+i),players:[]}));
    players.forEach((player,i)=>groups[i%groupCount].players.push(player));
    groups.forEach(g=>addRoundRobin(g.players,`Group ${g.name} · `));
   }else if(['Round robin','League'].includes(tournament.format)){
    addRoundRobin(players,'');
   }else{
    const shuffled=[...players].sort(()=>Math.random()-.5);
    const size=2**Math.ceil(Math.log2(shuffled.length)),rounds=Math.log2(size);
    const ids=Array.from({length:size-1},()=>crypto.randomUUID()),offsets=[];let running=0;
    for(let r=0;r<rounds;r++){offsets.push(running);running+=size/2**(r+1)}
    let idx=0;
    for(let r=0;r<rounds;r++){const count=size/2**(r+1);for(let j=0;j<count;j++){
     const p1=r===0?shuffled[j*2]||null:null,p2=r===0?shuffled[j*2+1]||null:null,bye=!!p1&&!p2;
     rows.push({id:ids[idx],tournament_id:tournament.id,round_name:r===rounds-1?'Final':r===rounds-2?'Semi-final':`Round ${r+1}`,player1_id:p1?.id||null,player2_id:p2?.id||null,score1:+tournament.starting_score,score2:+tournament.starting_score,legs1:0,legs2:0,status:bye?'completed':'queued',winner_id:bye?p1.id:null,next_match_id:r<rounds-1?ids[offsets[r+1]+Math.floor(j/2)]:null,next_slot:r<rounds-1?(j%2===0?1:2):null,turn_number:1});idx++;
    }}
    for(const row of rows){if(row.winner_id&&row.next_match_id){const next=rows.find(x=>x.id===row.next_match_id);if(next){if(row.next_slot===1)next.player1_id=row.winner_id;else next.player2_id=row.winner_id}}}
   }
   if(!rows.length)throw new Error('There are not enough players in the groups to create fixtures.');
   const {error}=await supabase.from('matches').insert(rows);if(error)throw error;
   await loadEvent(tournament.id);
   const label=tournament.format==='Groups + knockout'?'Group-stage fixtures':(['Round robin','League'].includes(tournament.format)?'Round-robin fixtures':'Knockout draw');
   flash(`${label} generated: ${rows.length} matches`);
  }catch(e){flash('Could not generate fixtures: '+e.message)}finally{setBusy(false)}
 }
 const advanceGroups=async()=>{
  if(!tournament)return;
  const groupMatches=matches.filter(m=>m.round.startsWith('Group '));
  if(!groupMatches.length||groupMatches.some(m=>m.status!=='completed')){flash('Complete every group match before creating the knockout.');return}
  if(matches.some(m=>!m.round.startsWith('Group '))){flash('The knockout stage has already been created.');return}
  const names=[...new Set(groupMatches.map(m=>m.round.match(/^Group ([A-Z])/ )?.[1]).filter(Boolean))].sort();
  const standings=names.map(name=>{
   const fixtures=groupMatches.filter(m=>m.round.startsWith(`Group ${name} ·`));
   const groupPlayers=[...new Map(fixtures.flatMap(m=>[m.p1,m.p2]).filter(Boolean).map(p=>[p.id,p])).values()];
   const table=groupPlayers.map(p=>{const played=fixtures.filter(m=>m.status==='completed'&&(m.p1?.id===p.id||m.p2?.id===p.id));const wins=played.filter(m=>m.winnerId===p.id);const legsFor=played.reduce((n,m)=>n+(m.p1?.id===p.id?m.legs1:m.legs2),0);const legsAgainst=played.reduce((n,m)=>n+(m.p1?.id===p.id?m.legs2:m.legs1),0);return {p,points:wins.length*2,diff:legsFor-legsAgainst,legsFor}}).sort((a,b)=>b.points-a.points||b.diff-a.diff||b.legsFor-a.legsFor||a.p.name.localeCompare(b.p.name));
   return {name,table};
  });
  const qualifiers=standings.flatMap(g=>g.table.slice(0,2).map((s,i)=>({...s,seed:i+1,group:g.name})));
  if(qualifiers.length<2){flash('Not enough group qualifiers to create a knockout.');return}
  if(!confirm(`Create the knockout stage with the top two from each group (${qualifiers.length} players)?`))return;
  setBusy(true);
  try{
   const winners=qualifiers.filter(q=>q.seed===1),runners=qualifiers.filter(q=>q.seed===2);
   const size=2**Math.ceil(Math.log2(qualifiers.length)),rounds=Math.log2(size),ids=Array.from({length:size-1},()=>crypto.randomUUID()),offsets=[];let running=0;
   const byeCount=size-qualifiers.length,byePlayers=[...winners,...runners].slice(0,byeCount);
   const remainingWinners=winners.filter(q=>!byePlayers.includes(q)),remainingRunners=runners.filter(q=>!byePlayers.includes(q));
   const pairings=byePlayers.map(q=>[q.p,null]);
   remainingWinners.forEach(w=>{let i=remainingRunners.findIndex(r=>r.group!==w.group);if(i<0)i=0;const [r]=remainingRunners.splice(i,1);if(r)pairings.push([w.p,r.p]);});
   while(remainingRunners.length){const first=remainingRunners.shift();let i=remainingRunners.findIndex(r=>r.group!==first.group);if(i<0)i=0;const second=remainingRunners.splice(i,1)[0];if(second)pairings.push([first.p,second.p]);else pairings.push([first.p,null]);}
   for(let r=0;r<rounds;r++){offsets.push(running);running+=size/2**(r+1)}
   const roundLabel=r=>r===rounds-1?'Final':r===rounds-2?'Semi-final':r===rounds-3?'Quarter-final':`Last ${size/2**(r+1)}`;
   const bracket=[];let idx=0;
   for(let r=0;r<rounds;r++){
    const count=size/2**(r+1);
    for(let j=0;j<count;j++){
     const p1=r===0?pairings[j]?.[0]||null:null,p2=r===0?pairings[j]?.[1]||null:null,bye=!!(p1||p2)&&(!p1||!p2),byeWinner=p1||p2;
     bracket.push({id:ids[idx],tournament_id:tournament.id,round_name:roundLabel(r),player1_id:p1?.id||null,player2_id:p2?.id||null,score1:+tournament.starting_score,score2:+tournament.starting_score,legs1:0,legs2:0,status:bye?'completed':'queued',winner_id:bye?byeWinner.id:null,next_match_id:r<rounds-1?ids[offsets[r+1]+Math.floor(j/2)]:null,next_slot:r<rounds-1?(j%2===0?1:2):null,turn_number:1});idx++;
    }
   }
   for(const row of bracket){if(row.winner_id&&row.next_match_id){const next=bracket.find(x=>x.id===row.next_match_id);if(next){if(row.next_slot===1)next.player1_id=row.winner_id;else next.player2_id=row.winner_id}}}
   const {error}=await supabase.from('matches').insert(bracket);if(error)throw error;
   await loadEvent(tournament.id);flash(`Knockout stage created with ${qualifiers.length} qualifiers`);
  }catch(e){flash('Could not create knockout stage: '+e.message)}finally{setBusy(false)}
 }
 const createBoards=async()=>{if(!tournament)return;const n=Math.max(1,Math.min(32,Number(boardCount)||1));setBusy(true);const rows=Array.from({length:n},(_,i)=>({tournament_id:tournament.id,board_number:i+1}));const {error}=await supabase.from('boards').upsert(rows,{onConflict:'tournament_id,board_number'});setBusy(false);if(error)flash(error.message);else{await loadEvent(tournament.id);flash(`${n} boards are ready`)}}
 const saveBoardScorer=async(board)=>{const scorer=(scorerDrafts[board.id]??board.scorer_name??'').trim();const {error}=await supabase.from('boards').update({scorer_name:scorer||null}).eq('id',board.id);if(error){flash(error.message);return}await loadEvent(tournament.id);flash(scorer?`Scorer assigned to Board ${board.board_number}`:`Scorer cleared from Board ${board.board_number}`)}
 const assignBoard=async(matchId,boardId)=>{if(boardId&&matches.some(m=>m.id!==matchId&&m.board?.id===boardId&&m.status!=='completed')){flash('That board already has an unfinished match. Complete or unassign it first.');return}const {error}=await supabase.from('matches').update({board_id:boardId||null}).eq('id',matchId);if(error)flash(error.message);else await loadEvent(tournament.id)}
 const saveResult=async(m,winnerId)=>{const {error}=await supabase.from('matches').update({winner_id:winnerId,status:'completed',updated_at:new Date().toISOString()}).eq('id',m.id);if(error){flash(error.message);return}if(m.nextMatchId){const next=matches.find(x=>x.id===m.nextMatchId);const field=m.nextSlot===1?'player1_id':'player2_id';const {error:advanceError}=await supabase.from('matches').update({[field]:winnerId,status:'queued'}).eq('id',m.nextMatchId);if(advanceError)flash('Winner saved but could not advance: '+advanceError.message)}await loadEvent(tournament.id);flash('Result saved and winner advanced')}
 const authSubmit=async e=>{e.preventDefault();setAuthError('');const fn=authMode==='signup'?supabase.auth.signUp({email:email.trim(),password}):supabase.auth.signInWithPassword({email:email.trim(),password});const {error}=await fn;if(error)setAuthError(error.message);else if(authMode==='signup')flash('Account created. Check your email if confirmation is enabled.')}
 if(window.location.pathname.startsWith('/kiosk/'))return <KioskView tokenValue={window.location.pathname.split('/').filter(Boolean)[1]||''}/>
 if(supabaseConfigured&&authLoading)return <div className="auth-screen"><div className="auth-card"><h1>OcheScore</h1><p>Checking organiser sign-in…</p></div></div>
 if(supabaseConfigured&&!session)return <div className="auth-screen"><form className="auth-card" onSubmit={authSubmit}><div className="brand-mark">O<span>S</span></div><div className="eyebrow">OCHESCORE</div><h1>{authMode==='signup'?'Create organiser account':'Organiser sign in'}</h1><label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input type="password" minLength="6" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary-btn" disabled={busy}>{authMode==='signup'?'Create account':'Sign in'}</button>{authError&&<p className="auth-error">{authError}</p>}<button type="button" className="auth-switch" onClick={()=>setAuthMode(authMode==='signup'?'signin':'signup')}>{authMode==='signup'?'Already registered? Sign in':'Create organiser account'}</button></form></div>
 const filteredPlayers=players.filter(p=>p.name.toLowerCase().includes(query.toLowerCase()))
 const activeMatches=matches.filter(m=>m.status!=='completed')
 const isGroups=tournament?.format==='Groups + knockout';
 const isRoundRobin=['Round robin','League'].includes(tournament?.format);
 const groupMatches=matches.filter(m=>m.round.startsWith('Group '));
 const groupNames=[...new Set(groupMatches.map(m=>m.round.match(/^Group ([A-Z])/ )?.[1]).filter(Boolean))].sort();
 const getTable=(fixtureSet,memberSet)=>memberSet.map(p=>{const played=fixtureSet.filter(m=>m.status==='completed'&&(m.p1?.id===p.id||m.p2?.id===p.id));const wins=played.filter(m=>m.winnerId===p.id);const legsFor=played.reduce((n,m)=>n+(m.p1?.id===p.id?m.legs1:m.legs2),0);const legsAgainst=played.reduce((n,m)=>n+(m.p1?.id===p.id?m.legs2:m.legs1),0);return {p,played:played.length,wins:wins.length,losses:played.length-wins.length,legsFor,legsAgainst,diff:legsFor-legsAgainst,points:wins.length*2}}).sort((a,b)=>b.points-a.points||b.diff-a.diff||b.legsFor-a.legsFor||a.p.name.localeCompare(b.p.name));
 const allGroupsComplete=groupMatches.length>0&&groupMatches.every(m=>m.status==='completed');
 const knockoutCreated=matches.some(m=>!m.round.startsWith('Group '));
 return <div className="app-shell"><aside className="sidebar"><div className="brand"><div className="brand-mark">O<span>S</span></div><div><b>OCHESCORE</b><small>TOURNAMENT MANAGER</small></div></div><div className="workspace-label">WORKSPACE</div><div className="nav-list">{[['overview','Overview',LayoutDashboard],['tournaments','Tournaments',Trophy],['players','Players',Users],['draw','Draw & results',Trophy],['boards','Board control',Monitor]].map(([id,label,I])=><button key={id} className={`nav-item ${tab===id?'active':''}`} onClick={()=>setTab(id)}><I size={18}/><span>{label}</span></button>)}</div><div className="sidebar-bottom"><div className="connection"><span className="online-dot"/><div><b>{supabaseReady?'Live database connected':'Database connected'}</b><small>{session?.user?.email||'Organiser'}</small></div></div><button className="signout-btn" onClick={()=>supabase.auth.signOut()}><LogOut size={15}/> Sign out</button></div></aside>
 <main className="main-area"><header className="topbar"><div className="crumb">OcheScore <ChevronRight size={14}/><b>{tab==='draw'?'Draw & results':tab==='boards'?'Board control':tab[0].toUpperCase()+tab.slice(1)}</b></div><div className="top-actions"><span className="live-pill"><span/> {supabaseReady?'LIVE DATABASE':'CONNECTED'}</span></div></header><div className="page-wrap">
 {tab==='overview'&&<><PageTitle title="Tournament control" subtitle="Manage your darts events from one place." action={<button className="primary-btn" onClick={()=>setShowCreate(true)}><Plus size={16}/> New tournament</button>}/>{tournament?<><div className="event-banner"><div className="event-copy"><span className="event-tag">FEATURED EVENT</span><h2>{tournament.name}</h2><p>{tournament.event_date||'Date not set'} · {tournament.venue||'Venue not set'} · {tournament.format}</p><div className="event-meta"><span>{players.length} entries</span><span>{matches.length} fixtures</span><span>{boards.length} boards</span></div></div><div className="event-right">🏆</div></div><div className="stats-grid"><Stat label="ENTRIES" value={players.length}/><Stat label="FIXTURES" value={matches.length}/><Stat label="IN PROGRESS" value={matches.filter(m=>m.status==='live').length}/><Stat label="COMPLETED" value={matches.filter(m=>m.status==='completed').length}/></div><div className="quick-panel panel"><h3>Quick actions</h3><button onClick={()=>setTab('players')}> <Users/> Add tournament players <ChevronRight/></button><button onClick={()=>setTab('draw')}><Trophy/> Generate draw and enter results <ChevronRight/></button><button onClick={()=>setTab('boards')}><Monitor/> Set up boards and tablets <ChevronRight/></button></div></>:<div className="empty-event"><Trophy/><b>No tournament selected</b><span>Create a tournament or select one from the Tournaments page.</span><button className="primary-btn" onClick={()=>setShowCreate(true)}>Create tournament</button></div>}</>}
 {tab==='tournaments'&&<><PageTitle title="Tournaments" subtitle="Create and switch between your events." action={<button className="primary-btn" onClick={()=>setShowCreate(true)}><Plus/> Create tournament</button>}/><div className="tournament-list">{tournaments.map(t=><div className="tournament-card" key={t.id}><div className="trophy-tile">🏆</div><div className="tournament-info"><h3>{t.name}</h3><p>{t.event_date||'Date not set'} · {t.venue||'Venue not set'}</p><div className="tournament-tags"><span>{t.format}</span><span>{t.starting_score}</span><span>{t.status==='completed'?'Completed':'Not completed'}</span></div></div><div className="tournament-actions"><button className="secondary-btn" onClick={()=>{setTournament(t);setTab('overview')}}>{tournament?.id===t.id?'Selected':'Open event'}</button>{t.status!=='completed'&&<button className="delete-tournament-btn" disabled={busy} title="Delete unfinished tournament" aria-label={`Delete ${t.name}`} onClick={()=>deleteTournament(t)}><Trash2 size={16}/> Delete</button>}</div></div>)}</div></>}
 {tab==='players'&&<><PageTitle title="Tournament players" subtitle={tournament?`Entries for ${tournament.name}`:'Select a tournament first.'}/>{tournament&&<><form className="panel add-player" onSubmit={addPlayer}><input required value={newPlayer} onChange={e=>setNewPlayer(e.target.value)} placeholder="Player full name"/><input value={nickname} onChange={e=>setNickname(e.target.value)} placeholder="Nickname (optional)"/><button className="primary-btn" disabled={busy}><Plus size={16}/> Add player</button></form><div className="panel"><div className="player-tools"><div className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search entries"/></div><span className="soft-tag">{players.length} ENTRIES</span></div><div className="table-wrap"><table><thead><tr><th>PLAYER</th><th>NICKNAME</th><th>SEED</th><th></th></tr></thead><tbody>{filteredPlayers.map(p=><tr key={p.id}><td><div className="player-cell"><span className="player-avatar">{initials(p.name)}</span><b>{p.name}</b></div></td><td>{p.nickname||'—'}</td><td>{p.seed||'—'}</td><td><button className="icon-btn" title="Remove player" onClick={()=>deletePlayer(p.id)}><Trash2 size={16}/></button></td></tr>)}</tbody></table></div></div></>}</>}
 {tab==='draw'&&<><PageTitle title="Draw & results" subtitle={isGroups?'Group fixtures, standings and knockout qualification.':isRoundRobin?'Round-robin fixtures and live league standings.':'Create a knockout bracket, allocate boards and record match winners.'} action={<button className="primary-btn" onClick={generateDraw} disabled={busy||players.length<2}><RefreshCw size={16}/> {busy?'Working…':isGroups?'Generate groups':isRoundRobin?'Generate round-robin fixtures':'Generate knockout draw'}</button>}/>{tournament&&<div className="info-strip"><Trophy/><div><b>{players.length} players · {matches.length} fixtures</b><span>{isGroups?`Players are split into balanced groups of up to ${tournament.group_size||4}. Everyone plays each other in their group; the top two qualify for the knockout.`:isRoundRobin?'Each player plays every other player once. League points: 2 for a win, 0 for a loss.':'Single-elimination bracket. First-round byes advance automatically.'}</span></div></div>}
 {isGroups&&groupNames.length>0&&<div className="group-tables">{groupNames.map(name=>{const fixtures=groupMatches.filter(m=>m.round.startsWith(`Group ${name} ·`));const memberSet=[...new Map(fixtures.flatMap(m=>[m.p1,m.p2]).filter(Boolean).map(p=>[p.id,p])).values()];const table=getTable(fixtures,memberSet);return <div className="panel league-panel" key={name}><h3>Group {name}</h3><div className="table-wrap"><table><thead><tr><th>#</th><th>PLAYER</th><th>P</th><th>W</th><th>L</th><th>LEGS +</th><th>LEGS −</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>{table.map((s,i)=><tr key={s.p.id}><td>{i+1}</td><td><b>{s.p.name}</b>{i<2&&<small className="qualifier-label"> QUALIFYING</small>}</td><td>{s.played}</td><td>{s.wins}</td><td>{s.losses}</td><td>{s.legsFor}</td><td>{s.legsAgainst}</td><td>{s.diff>0?'+':''}{s.diff}</td><td><b>{s.points}</b></td></tr>)}</tbody></table></div></div>})}</div>}
 {isGroups&&allGroupsComplete&&!knockoutCreated&&<div className="panel group-advance"><div><b>Group stage complete</b><span>The top two players in each group are ready to qualify.</span></div><button className="primary-btn" onClick={advanceGroups} disabled={busy}>{busy?'Working…':'Create knockout stage'}</button></div>}
 {isRoundRobin&&matches.length>0&&<div className="panel league-panel"><h3>League table</h3><div className="table-wrap"><table><thead><tr><th>#</th><th>PLAYER</th><th>P</th><th>W</th><th>L</th><th>LEGS +</th><th>LEGS −</th><th>DIFF</th><th>PTS</th></tr></thead><tbody>{getTable(matches.filter(m=>m.status==='completed'),players).map((s,i)=><tr key={s.p.id}><td>{i+1}</td><td><b>{s.p.name}</b></td><td>{s.played}</td><td>{s.wins}</td><td>{s.losses}</td><td>{s.legsFor}</td><td>{s.legsAgainst}</td><td>{s.diff>0?'+':''}{s.diff}</td><td><b>{s.points}</b></td></tr>)}</tbody></table></div><small className="league-note">Tie-break order: points, leg difference, legs won, then player name. A match counts when marked completed.</small></div>}
 <div className="fixture-list">{matches.map(m=><div className="panel fixture-admin" key={m.id}><div className="fixture-admin-head"><b>{m.round}</b><span className={`status ${m.status}`}>{m.status}</span></div><div className="fixture-versus"><span>{m.p1?.name||'TBC'}</span><b>VS</b><span>{m.p2?.name||'TBC'}</span></div><div className="fixture-controls"><label>Board<select value={m.board?.id||''} onChange={e=>assignBoard(m.id,e.target.value)}><option value="">Unassigned</option>{boards.map(b=><option key={b.id} value={b.id}>Board {b.board_number}</option>)}</select></label>{m.status!=='completed'&&m.p1&&m.p2&&<label>Winner<select defaultValue="" onChange={e=>e.target.value&&saveResult(m,e.target.value)}><option value="">Select winner…</option><option value={m.p1.id}>{m.p1.name}</option><option value={m.p2.id}>{m.p2.name}</option></select></label>}</div></div>)}</div>{matches.length===0&&<div className="empty-event"><Trophy/><b>No fixtures generated yet</b><span>Add at least two players, then generate the fixtures.</span></div>}</>}
 {tab==='boards'&&<><PageTitle title="Board control" subtitle="Create dartboards, assign fixtures and pair scoring tablets."/><div className="panel add-player"><label>Number of boards<input type="number" min="1" max="32" value={boardCount} onChange={e=>setBoardCount(e.target.value)}/></label><button className="primary-btn" onClick={createBoards} disabled={!tournament||busy}><Plus/> Create / update boards</button></div><div className="board-grid">{boards.map(b=><div className="board-card" key={b.id}><div className="board-card-head"><div className="board-icon"><Monitor/></div><div><b>Board {b.board_number}</b><small>{matches.find(m=>m.board?.id===b.id)?.round||'Available'}</small></div></div><div className="board-scorer-field"><label>Assigned scorer<input value={scorerDrafts[b.id]??b.scorer_name??''} onChange={e=>setScorerDrafts(v=>({...v,[b.id]:e.target.value}))} placeholder="Enter scorer name"/></label><button className="secondary-btn full-btn" type="button" onClick={()=>saveBoardScorer(b)}>Save scorer</button></div><button className="secondary-btn full-btn" onClick={()=>setSelectedBoard(b)}><QrCode size={16}/> Show pairing QR</button></div>)}</div><div className="panel"><h3>Assign fixtures to boards</h3>{activeMatches.map(m=><div className="fixture-row" key={m.id}><div className="fixture-names"><b>{m.p1?.name||'TBC'} vs {m.p2?.name||'TBC'}</b><small>{m.round}</small></div><select value={m.board?.id||''} onChange={e=>assignBoard(m.id,e.target.value)}><option value="">Unassigned</option>{boards.map(b=><option value={b.id} key={b.id}>Board {b.board_number}</option>)}</select></div>)}</div></>}
 </div></main>
 {showCreate&&<CreateModal close={()=>setShowCreate(false)} save={createTournament}/>}
 {selectedBoard&&<div className="modal-backdrop" onClick={()=>setSelectedBoard(null)}><div className="modal qr-modal" onClick={e=>e.stopPropagation()}><button className="close-btn" onClick={()=>setSelectedBoard(null)}><X/></button><h2>Board {selectedBoard.board_number}</h2><p>Scan this QR code on the scoring tablet.</p><div className="qr-frame"><QRCodeSVG value={`${window.location.origin}/kiosk/${selectedBoard.pairing_token}`} size={220}/></div><p className="pair-url">{window.location.origin}/kiosk/{selectedBoard.pairing_token}</p><button className="secondary-btn" onClick={()=>navigator.clipboard?.writeText(`${window.location.origin}/kiosk/${selectedBoard.pairing_token}`)}><Copy/> Copy kiosk link</button></div></div>}
 {notice&&<div className="toast"><Check size={16}/>{notice}</div>}
 </div>
}
function KioskView({tokenValue}){
 const [match,setMatch]=useState(null),[score,setScore]=useState(''),[pendingCheckout,setPendingCheckout]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('Loading board…')
 const refresh=async()=>{const {data,error}=await supabase.rpc('get_board_match',{p_token:tokenValue});if(error){setMessage(error.message);return}setMatch(data);setMessage(data?'Ready to score':'No match is currently assigned to this board.')}
 useEffect(()=>{refresh()},[tokenValue])
 const addDigit=d=>setScore(s=>(s.length>=3?s:s+d))
 const chooseBullWinner=async playerNumber=>{setBusy(true);const {data,error}=await supabase.rpc('set_board_bull_winner',{p_token:tokenValue,p_player_number:playerNumber});setBusy(false);if(error){setMessage(error.message);return}setMatch(data?.match_id?data:null);setMessage('Bull winner saved — first leg ready to start.')}
 const recordVisit=async checkoutValid=>{const n=Number(score);setBusy(true);setPendingCheckout(false);const {data,error}=await supabase.rpc('submit_board_visit',{p_token:tokenValue,p_score:n,p_checkout_valid:checkoutValid});setBusy(false);if(error){setMessage(error.message);return}setMatch(data?.match_id?data:null);setScore('');setMessage(data?.message||'Score recorded')}
 const submit=async e=>{e.preventDefault();const n=Number(score);if(score===''||!Number.isInteger(n)||n<0||n>180){setMessage('Enter a score from 0 to 180.');return}const remaining=match.turn_number===1?match.score1:match.score2;if(match.out_mode!=='Straight out'&&remaining>1&&n===remaining){setPendingCheckout(true);return}await recordVisit(false)}
 if(!match)return <div className="kiosk-shell"><main className="kiosk-main"><div className="brand-mark">O<span>S</span></div><h1>OcheScore</h1><p>{message}</p><button className="secondary-btn" onClick={refresh}>Refresh board</button></main></div>
 const bullNotChosen=match.leg_starter===null||match.leg_starter===undefined
 return <div className="kiosk-shell"><header className="kiosk-header"><div className="brand"><div className="brand-mark">O<span>S</span></div><div><b>OCHESCORE</b><small>SCORING KIOSK</small></div></div><div className="kiosk-board">BOARD {match.board_number} <span>● CONNECTED</span></div></header><main className="kiosk-main"><div className="kiosk-match-head"><span>{match.tournament_name} · {match.round_name}</span><h1>{match.starting_score} · {match.out_mode.toUpperCase()}</h1><div className="kiosk-scorer">SCORER: <b>{match.scorer_name||'Not assigned'}</b></div></div><div className="kiosk-scoreboard">{[1,2].map(i=><div className={`kiosk-player ${match.turn_number===i?'current':''}`} key={i}><div className="turn-label">{match.turn_number===i?'THROWING NOW':`PLAYER ${i}`}</div><h2>{i===1?match.player1_name:match.player2_name}</h2><div className="remaining">{i===1?match.score1:match.score2}</div><div className="legs-display">LEGS WON <b>{i===1?match.legs1:match.legs2}</b></div></div>)}</div>{bullNotChosen?<section className="bull-start-panel"><h2>Who won the bull?</h2><p>Press the name of the player who won the bull to choose who throws first in leg 1.</p><div className="bull-choice-buttons"><button className="primary-btn" disabled={busy} onClick={()=>chooseBullWinner(1)}>{match.player1_name}</button><button className="primary-btn" disabled={busy} onClick={()=>chooseBullWinner(2)}>{match.player2_name}</button></div></section>:<form className="score-entry" onSubmit={submit}><div className="entry-head"><div><small>ENTER VISIT SCORE</small><h3>How many did you score?</h3></div><strong className="score-display">{score||'—'}</strong></div><div className="score-keypad">{['1','2','3','4','5','6','7','8','9','clear','0','back'].map(k=><button type="button" key={k} className={['clear','back'].includes(k)?'keypad-action':''} onClick={()=>k==='clear'?setScore(''):k==='back'?setScore(s=>s.slice(0,-1)):addDigit(k)}>{k==='clear'?'Clear':k==='back'?'⌫':k}</button>)}</div><div className="quick-scores">{[26,41,45,57,60,81,85,100,121,140,180].map(n=><button type="button" key={n} onClick={()=>setScore(String(n))}>{n}</button>)}</div><button className="primary-btn submit-visit" disabled={busy||score===''}>{busy?'Saving…':'Enter score'}</button></form>}<div className="kiosk-feedback">{message}</div><button className="secondary-btn" onClick={refresh}>Refresh score</button><div className="kiosk-foot"><span><Wifi size={15}/> Connected to tournament</span><span>Confirm each visit with your opponent before submitting.</span></div></main>{pendingCheckout&&<div className="modal-backdrop checkout-modal-backdrop"><div className="modal checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title"><h2 id="checkout-title">Checkout confirmation</h2><p>That score takes {match.turn_number===1?match.player1_name:match.player2_name} to zero. Was the final dart on a {match.out_mode==='Double out'?'double':'double or treble'}?</p><div className="modal-actions checkout-actions"><button type="button" className="secondary-btn" disabled={busy} onClick={()=>recordVisit(false)}>No — bust</button><button type="button" className="primary-btn" disabled={busy} onClick={()=>recordVisit(true)}>Yes — checkout</button></div></div></div>}</div>
}
function Ton180(){return 180}
function PageTitle({title,subtitle,action}){return <div className="page-title"><div><div className="eyebrow">OCHESCORE</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>}
function Stat({label,value}){return <div className="stat-card"><div className="stat-top"><span>{label}</span></div><div className="stat-value">{value}</div></div>}
function CreateModal({close,save}){const [name,setName]=useState('Level Up Open'),[venue,setVenue]=useState('Hemsworth'),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[format,setFormat]=useState('Knockout'),[groupSize,setGroupSize]=useState('4'),[start,setStart]=useState('501'),[out,setOut]=useState('Double out'),[legs,setLegs]=useState('5'),[busy,setBusy]=useState(false),[error,setError]=useState('');const submit=async e=>{e.preventDefault();setBusy(true);try{await save({name,venue,date,format,groupSize:Number(groupSize),start,out,legs})}catch(x){setError(x.message)}finally{setBusy(false)}};return <div className="modal-backdrop" onClick={close}><form className="modal create-modal" onSubmit={submit} onClick={e=>e.stopPropagation()}><button type="button" className="close-btn" onClick={close}><X/></button><h2>Create tournament</h2><label>Tournament name<input required value={name} onChange={e=>setName(e.target.value)}/></label><label>Venue<input value={venue} onChange={e=>setVenue(e.target.value)}/></label><label>Event date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><div className="form-row"><label>Format<select value={format} onChange={e=>setFormat(e.target.value)}><option>Knockout</option><option>Groups + knockout</option><option>Round robin</option><option>League</option></select></label><label>Starting score<select value={start} onChange={e=>setStart(e.target.value)}><option>301</option><option>501</option><option>701</option></select></label></div>{format==='Groups + knockout'&&<label>Players per group<select value={groupSize} onChange={e=>setGroupSize(e.target.value)}><option value="3">3 players</option><option value="4">4 players</option><option value="5">5 players</option><option value="6">6 players</option><option value="7">7 players</option><option value="8">8 players</option></select><small>Groups will be balanced as evenly as possible, without exceeding this size.</small></label>}<div className="form-row"><label>Out mode<select value={out} onChange={e=>setOut(e.target.value)}><option>Double out</option><option>Straight out</option><option>Master out</option></select></label><label>Legs to play<input type="number" min="1" max="21" value={legs} onChange={e=>setLegs(e.target.value)}/></label></div>{error&&<p className="auth-error">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={busy}>{busy?'Saving…':'Create tournament'}</button></div></form></div>}
