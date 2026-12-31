import {snapshot} from './swap-home.mjs'
import {amount} from './portfolio.mjs'
import orbit from './verified.json' with {type:'json'}
import claims from '../privacy/fixtures/testnet-claims.json' with {type:'json'}
import escrow from '../privacy/fixtures/testnet-escrow.json' with {type:'json'}
import settlement from '../privacy/fixtures/testnet-settlement.json' with {type:'json'}

export const recordedRounds=[
 {sale:claims.sale,title:'Veil Claims',symbol:'VCLM',label:'Settled',detail:'2 withdrawals',action:'View round',page:'private',art:'gem'},
 {sale:escrow.sale,title:'Escrow round',symbol:'XLM',label:'Refunded',detail:'200 test XLM returned',action:'See refunds',page:'proof',art:'tide'},
 {sale:settlement.sale,title:'Sealed allocation',symbol:'Groth16',label:'Proof only',detail:'2 bids · No funds held',action:'See proof',page:'proof',art:'prism'}
]
export function archivedOrbit(){
 const {market,last}=snapshot()
 return {index:1,recorded:true,item:{name:'Veil Orbit',ticker:'VORB',sale:orbit.id,asset:orbit.asset},data:{...market,asset:orbit.asset,bids:0},ledger:last.ledger}
}
export function ribbon(root,child){
 if(!root||root.children.length)return
 const {trades}=snapshot()
 for(const t of trades.slice().reverse()){
  const link=child(root,'a',null)
  link.href='https://stellar.expert/explorer/testnet/tx/'+t.hash
  link.target='_blank';link.rel='noopener noreferrer'
  link.title='Stellar Expert · Ledger '+t.ledger
  child(link,'b','$VORB')
  child(link,'span',t.buy?'Buy':'Sell',t.buy?'bidUp':'bidDown')
  child(link,'span',amount(t.xlm)+' XLM')
 }
}
const shapes={
 moon:'<path fill="url(#light)" d="M159 22a80 80 0 1 0 45 117A76 76 0 0 1 159 22Z"/><path fill="#faffcc" d="M164 44l7 24 21 8-21 6-7 25-7-25-21-6 21-8Z"/>',
 money:'<circle cx="128" cy="100" r="74" fill="url(#light)"/><circle cx="128" cy="100" r="64" fill="none" stroke="#3f4c09" stroke-width="3"/><path d="M151 71c-6-13-45-12-45 9 0 23 44 13 44 38 0 24-41 24-47 8M128 50v100" stroke="#151e05" stroke-width="11" fill="none"/>',
 frost:'<g fill="url(#light)" stroke="#d6fff9" stroke-width="1">'+Array.from({length:6},(_,i)=>'<path transform="rotate('+i*60+' 128 100)" d="M128 16l19 43-19 41-19-41Z"/>').join('')+'</g>',
 flare:'<circle cx="129" cy="104" r="66" fill="url(#light)"/><path fill="#42253d" d="M48 85l70 16 59-50-32 53 35-10-35 25-29 18-38 7 28-23Z"/>',
 arc:'<g fill="none" stroke="url(#light)" stroke-width="7">'+[0,1,2,3,4,5].map(i=>'<path transform="translate(0 '+i*11+')" d="M46 79Q91 25 126 75T212 73"/>').join('')+'</g>',
 night:'<g fill="url(#light)">'+[20,39,60,35,75,49,22,38,12].map((r,i)=>'<rect x="'+(44+i*20)+'" y="'+(100-r)+'" width="10" height="'+2*r+'" rx="5"/>').join('')+'</g>',
 orbit:'<circle cx="128" cy="101" r="60" fill="url(#light)"/><g transform="rotate(-29 128 101)" fill="none" stroke="#d4fff1"><ellipse cx="128" cy="101" rx="105" ry="19" stroke-width="3"/><ellipse cx="128" cy="101" rx="112" ry="25" opacity=".55"/><circle cx="220" cy="89" r="5" fill="white"/></g>',
 gem:'<path fill="url(#light)" d="M128 24 193 67 193 136 128 178 63 136 63 67Z"/><path fill="#24174a" d="M128 50 171 79 171 124 128 152 85 124 85 79Z"/><path fill="url(#light)" d="M101 84h17l10 23 11-23h17l-22 40h-12z"/>',
 tide:'<g fill="none" stroke="url(#light)" stroke-width="11" transform="rotate(-30 128 100)">'+[0,1,2,3,4].map(i=>'<ellipse cx="128" cy="'+(58+i*21)+'" rx="64" ry="28"/>').join('')+'</g>',
 prism:'<g fill="none" stroke="url(#light)" stroke-width="4">'+Array.from({length:12},(_,i)=>'<path transform="rotate('+i*5+' 128 107)" d="M128 25 203 151 53 151Z"/>').join('')+'</g>'
}
export function marketArt(item,index){
 if(item.sale===orbit.id)return 'orbit'
 return ({MOON:'moon',M0NEY:'money',GLCR:'frost',FINCH:'flare',TARC:'arc',NSIG:'night'})[item.ticker]??['prism','gem','tide','orbit'][index%4]
}
export function artwork(type){
 const palettes={moon:['#ffefa4','#a25824'],money:['#caff58','#679222'],frost:['#9bedff','#2760cb'],flare:['#ffcf72','#d75140'],arc:['#89ffde','#0c8a7e'],night:['#ffc2fb','#8551db'],orbit:['#37efd5','#004a69'],gem:['#d3abff','#7241c7'],tide:['#ffd793','#a95528'],prism:['#87d4ff','#1e56c1']}
 const [a,b]=palettes[type]
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 200"><defs><radialGradient id="light" cx="30%" cy="12%" r="90%"><stop stop-color="white"/><stop offset=".3" stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></radialGradient><radialGradient id="bg"><stop stop-color="'+b+'"/><stop offset="1" stop-color="#0a1722"/></radialGradient></defs><rect width="256" height="200" fill="url(#bg)"/>'+Array.from({length:64},(_,i)=>'<circle fill="white" opacity=".55" r="'+(i%7===0?1.3:.55)+'" cx="'+((i*173)%256)+'" cy="'+((i*i*29+7)%200)+'"/>').join('')+shapes[type]+'</svg>'
 return 'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")'
}
export function cover(parent,child,type,phase,history=[]){
 const art=child(parent,'span',null,'tokenArt')
 art.style.backgroundImage=artwork(type)
 child(art,'span',phase,'phaseBadge')
 if(history.length>1){
  const values=history.map(t=>Number(t.x)/Number(t.y))
  const min=Math.min(...values),spread=Math.max(...values)-min
  const points=values.map((v,i)=>[i*220/(values.length-1),35-(v-min)/(spread||1)*30].join(',')).join(' ')
  const trace=child(art,'span',null,'tokenLine')
  trace.innerHTML='<svg aria-label="Recorded price trend" role="img" viewBox="0 0 220 40"><polyline points="'+points+'" fill="none" stroke="#70ffd0" stroke-width="2"/></svg>'
 }
 return art
}
export function roundCard(root,child,round,go){
 const card=child(root,'article',null,'boardCard historyCard')
 const button=child(card,'button',null,'launchRow')
 cover(button,child,round.art,round.label)
 child(button,'strong',round.title)
 child(button,'small',round.symbol+' · Testnet archive')
 child(button,'span',round.detail,'meta')
 const foot=child(button,'span',null,'marketFoot')
 child(foot,'small',round.sale.slice(0,5)+'…'+round.sale.slice(-4))
 child(foot,'b',round.action+' →')
 button.onclick=()=>go(round)
}
