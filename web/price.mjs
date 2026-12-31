import {createChart,CandlestickSeries,HistogramSeries,LineSeries,CrosshairMode} from 'lightweight-charts'
import {candles} from './candles.mjs'
import {amount} from './portfolio.mjs'

const green='#43d6ad',red='#ff657e'
const number=value=>Number(value)/1e7
const priceFormat={type:'price',precision:7,minMove:0.0000001}
const stamp=time=>new Date(time*1000).toISOString().slice(0,19).replace('T',' ')+' UTC'
function add(parent,tag,cls,text=''){
 const node=document.createElement(tag)
 node.className=cls
 node.textContent=text
 parent.append(node)
 return node
}

export function mountPrice(root,symbol,initialMode='Candles'){
 const toolbar=add(root,'div','candleTools')
 const intervals=add(toolbar,'div','candleGroup')
 const modes=add(toolbar,'div','candleGroup')
 const fit=add(toolbar,'button','fitChart','Fit')
 fit.title='Fit all trades'
 const expand=add(toolbar,'button','expandChart','Expand')
 const legend=add(root,'div','ohlc')
 const timestamp=add(legend,'small','')
 const values=add(legend,'div','')
 const canvas=add(root,'div','candleCanvas')
 canvas.setAttribute('aria-label',symbol+' price chart in XLM per million tokens')
 const footer=add(root,'div','candleFoot')
 const label=add(footer,'span','','XLM per 1M '+symbol)
 const credit=add(footer,'a','','TradingView Lightweight Charts\u2122 \u00a9 2026 TradingView, Inc.')
 credit.href='https://www.tradingview.com/'
 credit.target='_blank'
 credit.rel='noopener noreferrer'
 let interval=30,mode=initialMode,rows=[],bars=[],index=new Map(),chart,series,volume
 function options(group,items,selected,change){
  for(const [title,value] of items){
   const b=add(group,'button','',title)
   b.setAttribute('aria-pressed',String(value===selected))
   b.onclick=()=>{
    for(const other of group.children)other.setAttribute('aria-pressed',String(other===b))
    change(value)
   }
  }
 }
 options(intervals,[['30s',30],['1m',60],['5m',300],['15m',900],['1h',3600],['4h',14400],['1D',86400]],interval,v=>{interval=v;draw()})
 options(modes,[['Candles','Candles'],['Line','Line']],mode,v=>{mode=v;draw()})
 function show(bar){
  timestamp.textContent=stamp(bar.time)+'  /  '+bar.count+(bar.count===1?' swap':' swaps')
  values.replaceChildren()
  for(const [key,name] of [['open','O'],['high','H'],['low','L'],['close','C'],['volume','Vol']]){
   const entry=add(values,'span','',name+' ')
   add(entry,'b',bar.close>=bar.open?'positive':'negative',amount(bar[key])+(key==='volume'?' XLM':''))
  }
 }
 let slots=0
 function reset(){
  if(!chart||!bars.length)return
  const scale=chart.timeScale()
  const width=scale.width()||canvas.clientWidth-88
  const count=Math.max(12,slots+4)
  scale.applyOptions({barSpacing:Math.max(.1,width/count),rightOffset:(count-slots)/2})
  scale.scrollToPosition((count-slots)/2,false)
 }
 fit.onclick=reset
 expand.onclick=()=>{
  const wide=root.classList.toggle('wideChart')
  expand.textContent=wide?'Collapse':'Expand'
  if(wide)root.scrollIntoView({block:'nearest'})
  requestAnimationFrame(reset)
 }
 function dispose(){
  chart?.remove()
  chart=null
 }
 const observer=new MutationObserver(()=>{
  if(!canvas.isConnected){observer.disconnect();dispose()}
 })
 observer.observe(root.closest('#ops')||document.body,{childList:true,subtree:true})
 function draw(keepView=false){
  bars=candles(rows,interval)
  const reuse=keepView&&chart&&bars.length
  if(!reuse){
   dispose()
   canvas.replaceChildren()
  }
  legend.hidden=fit.disabled=expand.disabled=!bars.length
  if(!bars.length){
   root.classList.remove('wideChart')
   expand.textContent='Expand'
   add(canvas,'p','chartEmpty','No confirmed swaps in this period.')
   return
  }
  index=new Map(bars.map(bar=>[bar.time,bar]))
  show(bars.at(-1))
  if(!reuse){
  chart=createChart(canvas,{
   autoSize:true,layout:{background:{color:'#111d28'},textColor:'#b1c5d3',fontSize:11,attributionLogo:true},
   grid:{vertLines:{color:'#192936'},horzLines:{color:'#20313e'}},
   crosshair:{mode:CrosshairMode.Normal,vertLine:{labelBackgroundColor:'#235969'},horzLine:{labelBackgroundColor:'#235969'}},
   timeScale:{timeVisible:true,secondsVisible:interval<60,borderColor:'#302e40',rightOffset:2,minBarSpacing:.1},
   rightPriceScale:{borderColor:'#302e40',scaleMargins:{top:.1,bottom:.26}},
   localization:{locale:'en-GB',timeFormatter:stamp},handleScroll:{vertTouchDrag:false}
  })
  series=mode==='Candles'?chart.addSeries(CandlestickSeries,{priceFormat,upColor:green,downColor:red,wickUpColor:green,wickDownColor:red,borderVisible:false}):
   chart.addSeries(LineSeries,{priceFormat,color:'#63e7bb',lineWidth:2,pointMarkersVisible:bars.length<60})
  volume=chart.addSeries(HistogramSeries,{priceScaleId:'volume',priceFormat:{type:'volume'},lastValueVisible:false,priceLineVisible:false})
  volume.priceScale().applyOptions({scaleMargins:{top:.83,bottom:0}})
  chart.subscribeCrosshairMove(event=>show(index.get(event.time)??bars.at(-1)))
  }
  const prices=[],volumes=[]
  let compressed=false
  for(const bar of bars){
   const {time,open,high,low,close}=bar
   if(prices.length){
    const previous=prices.at(-1).time
    const gap=(time-previous)/interval-1
    const limit=bars.length>300?1:6
    if(gap>limit)compressed=true
    for(let i=1;i<=Math.min(gap,limit);i++){
     prices.push({time:previous+interval*Math.floor(i*(gap+1)/(Math.min(gap,limit)+1))})
    }
   }
   prices.push(mode==='Candles'?{time,open:number(open),high:number(high),low:number(low),close:number(close)}:{time,value:number(close)})
   volumes.push({time,value:number(bar.volume),color:(close>=open?green:red)+'77'})
  }
  slots=prices.length
  label.textContent='XLM per 1M '+symbol+(compressed?' / Inactive gaps compressed':'')
  series.setData(prices)
  volume.setData(volumes)
  if(!reuse)requestAnimationFrame(reset)
 }
 return trades=>{rows=trades;draw(true)}
}
