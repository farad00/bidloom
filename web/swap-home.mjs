import {tradeQuote,tradeDetails,unit} from './math.mjs'
import {amount} from './portfolio.mjs'
import {initialHistory} from './sync.mjs'
import receipts from './trade-receipts.json' with {type:'json'}
import verified from './verified.json' with {type:'json'}

export function snapshot(){
 const trades=initialHistory(verified.id,verified.asset).trades.slice().sort((a,b)=>a.ledger-b.ledger)
 const last=receipts.map(t=>t.swap).sort((a,b)=>b.ledger-a.ledger)[0]
 return {trades:trades.filter(t=>t.ledger<=last.ledger),last,market:{state:1,x:BigInt(last.x),y:BigInt(last.y)}}
}
const paths={
 chart:'M3 3v18h18M6 15l5-6 4 3 6-8',flip:'M7 4v16l-4-4M17 20V4l4 4',
 refresh:'M20 10a8 8 0 1 0-1 7M20 4v6h-6',settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5v4h4V5zM13 15v4h4v-4z',
 swap:'M3 8h17l-4-4M21 16H4l4 4',arrow:'M6 18 18 6M7 6h11v11'
}
const icon=k=>'<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[k]+'"/></svg>'
const coin=name=>'<span class="token '+name+'"><svg viewBox="0 0 32 32" aria-hidden="true">'+(name==='XLM'?'<circle fill="#f6f8fd" cx="16" cy="16" r="16"/><g stroke="#111923" stroke-width="2.2" fill="none"><path d="M7 18A9 9 0 0 1 23 10M25 14A9 9 0 0 1 9 22M4 20 28 8M4 24 28 12"/></g>':'<circle fill="#8276ff" cx="16" cy="16" r="16"/><circle cx="16" cy="16" r="8" fill="#dfe3ff"/><ellipse cx="16" cy="16" rx="14" ry="4" transform="rotate(-32 16 16)" fill="none" stroke="#fff" stroke-width="1.5"/>')+'</svg>'+name+'</span>'
export function swapHome(root,{fetchPool,review,showMarkets}){
 const {market,last,trades}=snapshot()
 let pool=market,buy=true,live=false,attempt=0,valid=false
 const $=id=>root.querySelector('#'+id)
 root.className='swapStage'
 root.innerHTML=`
 <section class="swapDesk">
 <div class="swapBar"><h2 aria-level="1">${icon('swap')} Swap</h2>
 <button id="seeChart" aria-expanded="false" aria-controls="historyPanel">${icon('chart')} Chart</button>
 <button id="reprice" title="Refresh reserves" aria-label="Refresh reserves">${icon('refresh')}</button>
 <button id="prefs" aria-label="Slippage settings" aria-controls="settingsPanel" aria-expanded="false">${icon('settings')}</button></div>
 <div id="historyPanel" hidden><strong>VORB / XLM</strong><small>Recorded swaps · XLM per 1M VORB</small><div id="trace"></div></div>
 <div id="settingsPanel" hidden><label for="tolerance">Slippage limit</label><select id="tolerance"><option value="10">0.1%</option><option value="50" selected>0.5%</option><option value="100">1%</option></select></div>
 <div class="swapCard">
 <div class="currencyBox"><div class="boxTop"><label for="fromValue">Selling</label><div id="sizes"></div></div>
 <div class="boxValue"><span id="fromToken"></span><input id="fromValue" type="text" inputmode="decimal" autocomplete="off" value="1" aria-describedby="quoteError"></div></div>
 <button id="reverse" aria-label="Reverse swap direction">${icon('flip')}</button>
 <div class="currencyBox"><div class="boxTop"><span id="toLabel">Buying</span><span>Estimated</span></div>
 <div class="boxValue"><span id="toToken"></span><output id="toValue" aria-labelledby="toLabel" for="fromValue"></output></div></div>
 <p id="quoteError" role="alert" hidden></p>
 <button id="reviewSwap">Open market</button>
 <div id="reserveState" role="status"></div>
 </div>
 <details class="feeBox"><summary><span id="rate"></span><span id="slip"></span></summary>
 <div><span>Minimum received</span><b id="minimum"></b></div><div><span>Price impact</span><b id="impact"></b></div><div><span>Pool fee</span><b>0.25%</b></div></details>
 <div class="swapFoot"><button id="pickMarket">Browse markets →</button><a target="_blank" rel="noopener noreferrer" href="https://stellar.expert/explorer/testnet/tx/${last.hash}">Last indexed swap ${icon('arrow')}</a></div>
 </section>`
 const prices=trades.map(t=>Number(t.x)/Number(t.y)*1e6)
 const lo=Math.min(...prices),hi=Math.max(...prices)
 const points=prices.map((v,i)=>[i*440/Math.max(1,prices.length-1),80-70*(v-lo)/(hi-lo||1)].join(',')).join(' ')
 $('trace').innerHTML='<svg role="img" aria-label="Recorded prices from '+prices[0].toFixed(5)+' to '+prices.at(-1).toFixed(5)+' XLM" viewBox="-4 0 448 90"><polyline points="'+points+'" stroke="#6fe7c5" stroke-width="2" fill="none"/></svg>'
 for(const [id,panel] of [['prefs','settingsPanel'],['seeChart','historyPanel']])$(id).onclick=()=>{
  $(panel).hidden=!$(panel).hidden
  $(id).setAttribute('aria-expanded',String(!$(panel).hidden))
 }
 const instance=$('reprice')
 function update(){
  const bps=Number($('tolerance').value)
  $('slip').textContent='Slippage '+bps/100+'%'
  $('rate').textContent='1M VORB ≈ '+amount(pool.x*1000000n*unit/pool.y)+' XLM'
  try{
   const q=tradeQuote(pool,buy,$('fromValue').value,bps)
   const {impact}=tradeDetails(pool,buy,q)
   $('toValue').textContent=amount(q.output)
   $('minimum').textContent=amount(q.minimum)+(buy?' VORB':' XLM')
   $('impact').textContent=(Number(impact)/100).toFixed(2)+'%'
   $('quoteError').hidden=impact<500n
   $('quoteError').textContent=impact>=500n?'High price impact. Try a smaller amount.':''
   valid=true
  }catch(e){
   valid=false
   $('minimum').textContent=$('impact').textContent=$('toValue').textContent='—'
   $('quoteError').hidden=false
   $('quoteError').textContent=e.message
  }
  $('fromValue').setAttribute('aria-invalid',String(!valid))
  $('reviewSwap').disabled=!valid
 }
 function side(){
  $('fromToken').innerHTML=coin(buy?'XLM':'VORB')
  $('toToken').innerHTML=coin(buy?'VORB':'XLM')
  $('fromValue').setAttribute('aria-label',buy?'XLM to sell':'VORB to sell')
  $('sizes').replaceChildren()
  for(const n of buy?[1,5,10,25]:[1000,10000,100000,1000000]){
   const b=document.createElement('button')
   b.textContent=n>=1e6?'1M':n>=1000?n/1000+'K':String(n)
   b.onclick=()=>{$('fromValue').value=String(n);update()}
   $('sizes').append(b)
  }
  update()
 }
 const archived='Recorded pool · Ledger '+last.ledger.toLocaleString('en-US')
 async function load(){
  const n=++attempt
  live=false;pool=market
  $('reserveState').textContent=archived+' · Checking Testnet…'
  $('reviewSwap').textContent='View recorded trades'
  update()
  try{
   const data=await fetchPool()
   if(n!==attempt||instance!==$('reprice'))return
   if(data.asset!==verified.asset||data.state!==1||data.x<=0n||data.y<=0n)throw Error()
   pool=data;live=true
   $('reserveState').textContent='Stellar Testnet · Updated '+new Date().toLocaleTimeString()
   $('reviewSwap').textContent='Review swap'
   update()
  }catch{
   if(n===attempt&&instance===$('reprice'))$('reserveState').textContent=archived+' · Offline estimate'
  }
 }
 $('reviewSwap').onclick=()=>{
  if(!valid)return
  if(live)return review({id:verified.id,value:$('fromValue').value,buy,limit:$('tolerance').value})
  if($('historyPanel').hidden)$('seeChart').click()
  $('seeChart').focus()
 }
 $('fromValue').oninput=$('tolerance').onchange=update
 $('reverse').onclick=()=>{buy=!buy;$('fromValue').value=buy?'1':'1000000';side()}
 $('pickMarket').onclick=showMarkets
 $('reprice').onclick=load
 side()
 load()
}

