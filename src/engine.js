import Papa from 'papaparse'
import Decimal from 'decimal.js'
const D=Decimal.clone({precision:36,rounding:Decimal.ROUND_HALF_UP})
const fail=m=>{throw new Error(m)}
const norm=x=>x.trim().toLowerCase().replace(/[._]/g,'').replace(/\s+/g,' ')
const cols={
 spend:['cost','spend','amount spent','ad spend','total cost'],
 conversions:['conversions','orders','conv','purchases','results'],
 clicks:['clicks','clicks (all)'], impressions:['impressions','impr'],
 revenue:['conv value','conversion value','revenue','sales','purchase conversion value'],
 currency:['currency','currency code','account currency'], account:['account id','customer id','account','account name'],
 campaign:['campaign','campaign name','campaign id'],date:['day','date','month']
}
export const names={spend:'Spend',conversions:'Conversions',clicks:'Clicks',impressions:'Impressions',revenue:'Revenue',cpa:'CPA',roas:'ROAS',cpc:'CPC',ctr:'CTR',cvr:'Click conversion rate',cpm:'CPM'}
export const formulas={cpa:['spend','conversions',1],roas:['revenue','spend',1],cpc:['spend','clicks',1],ctr:['clicks','impressions',100],cvr:['conversions','clicks',100],cpm:['spend','impressions',1000]}
export const unit=k=>['ctr','cvr'].includes(k)?'%':k==='roas'?'×':''
export const sample='Campaign,Currency,Cost,Clicks,Impressions,Conversions,Conv. value\nBrand,USD,1000,500,10000,50,5000\nGeneric,USD,4500,1500,50000,90,11500'
export const sampleReport='North Bay Coffee\nNovember 2026\nSpend: $5,500\nConversions: 140\nCPA: $35.00\nROAS: 3.00x\nCTR: 3.50%\nClicks: 2,000'
function number(s,where,claim=false){
 let str=String(s).trim()
 if(claim)str=str.replace(/\s*(?:%|x|×)$/i,'')
 str=str.replace(/^[$£€]\s*/,'')
 if(str.length>28||!/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(str))fail(where+': use plain numbers with a decimal point. Check blanks, filters and separators.')
 return new D(str.replaceAll(',',''))
}
export function parse(csv){
 if(typeof csv!=='string'||csv.length>3000000)fail('Use a CSV under 3 million characters.')
 let text=csv.replace(/^\uFEFF/,'').trim()
 let lines=text.split(/\r\n|\n|\r/)
 let start=lines.slice(0,16).findIndex(line=>/([,;\t]|^)"?\s*(?:(?:total )?cost|(?:ad )?spend|amount spent(?: \([A-Z]{3}\))?)\s*"?\s*([,;\t]|$)/i.test(line))
 if(start<0)fail('Add a Cost or Spend header. Use the template for a supported layout.')
 const p=Papa.parse(lines.slice(start).join('\n'),{skipEmptyLines:false,delimitersToGuess:[',','\t',';']})
 if(p.errors.some(e=>e.code!=="UndetectableDelimiter"||/[,;\t]/.test(lines[start]))||p.data.some(row=>row.some(s=>/[\r\n]/.test(s))))fail('CSV contains malformed or multiline records. Use one record per line.')
 const head=p.data.shift().map(norm)
 let fields={},warnings=[],currencies=new Set(),accounts=new Set(),dates=new Set(),seen=new Set(),ranges=[],omitted=[]
 const moneyHeader=/^amount spent \(([a-z]{3})\)$/
 for(const [k,list] of Object.entries(cols)){
  const matches=head.map((h,i)=>list.includes(h)||(k==='spend'&&moneyHeader.test(h))?i:-1).filter(i=>i>=0)
  if(matches.length>1)fail('Multiple '+k+' columns. Keep only the intended column.')
  if(matches.length)fields[k]=matches[0]
 }
 if(fields.spend==null)fail('Spend header missing.')
 if(head[fields.spend].match(moneyHeader))currencies.add(head[fields.spend].match(moneyHeader)[1].toUpperCase())
 const sums={}
 for(const key in fields)if(names[key])sums[key]=new D(0)
 if(head[fields.conversions]==='results')warnings.push('Confirm that Results represents the same conversion event for every campaign.')
 if(start)warnings.push('Skipped '+start+' lines before the header. Check the export dates and filters.')
 for(const [i,row] of p.data.entries()){
  const n=i+start+2
  if(row.every(s=>!s.trim()))continue
  if(row.length!==head.length)fail('Row '+n+' has a different column count.')
  if(row.some((s,j)=>![fields.spend,fields.clicks,fields.conversions,fields.revenue,fields.impressions].includes(j)&&/^(?:(?:grand |sub ?)?totals?)(?:\s*:.*)?$/i.test(s.trim()))){omitted.push(n);continue}
  let fingerprint=JSON.stringify(row.map(x=>x.trim()))
  if(seen.has(fingerprint))fail('Identical record at row '+n+'. Remove duplicate rows or add identifiers to distinguish them.')
  seen.add(fingerprint)
  if(seen.size>20000)fail('Use up to 20,000 rows per review.')
  for(const [k,bag] of [['currency',currencies],['account',accounts],['date',dates]])if(fields[k]!=null){
   let val=row[fields[k]].trim()
   if(!val)fail('Missing '+k+' in row '+n)
   if(k==='currency'&&!/^[a-z]{3}$/i.test(val))fail('Use a three-letter currency code in row '+n)
   bag.add(val.toUpperCase())
  }
  let last=ranges.at(-1)
  if(last&&last[1]===n-1)last[1]=n
  else ranges.push([n,n])
  for(const k in sums){
   let raw=row[fields[k]].trim()
   if(/^[$£€]/.test(raw)){
    if(!['spend','revenue'].includes(k))fail('Currency in count column at row '+n)
    currencies.add(({'£':'GBP','€':'EUR','$':'$'})[raw[0]])
   }
   const x=number(raw,names[k]+' row '+n)
   if(x.lt(0)&&k!=='revenue')fail('Negative '+k+' at row '+n+'. Review adjustments separately.')
   if(['clicks','impressions'].includes(k)&&!x.isInteger())fail('Non-integer '+k+' at row '+n)
   sums[k]=sums[k].plus(x)
  }
 }
 if(!seen.size)fail('No campaign rows found.')
 if(currencies.has('$')&&currencies.size===2&&[...currencies].some(c=>/^(USD|CAD|AUD|NZD|SGD|HKD)$/.test(c)))currencies.delete('$')
 if(currencies.size>1||accounts.size>1)fail('Multiple currencies or accounts detected. Split them into separate reviews.')
 if(omitted.length)warnings.push('Skipped total rows '+omitted.slice(0,20).join(', ')+'. Confirm their labels.')
 if(!currencies.size||currencies.has('$'))warnings.push('Currency not established. Confirm all amounts use the same currency.')
 if(!accounts.size)warnings.push('No account identifier. Check that the export belongs to the intended client.')
 if(dates.size>1)warnings.push('Multiple dates in this export. Confirm the reporting range before relying on the totals.')
 if(!dates.size)warnings.push('No date column. Confirm that the export covers the report period.')
 const value=Object.fromEntries(Object.entries(sums).map(([k,x])=>[k,x.toString()]))
 const evidence={}
 for(const [k,[a,b,f]] of Object.entries(formulas)){
  if(sums[a]&&sums[b]&&!sums[b].isZero()){
   value[k]=sums[a].times(f).div(sums[b]).toString()
   evidence[k]=names[a]+' ÷ '+names[b].toLowerCase()+' = '+value[a]+' ÷ '+value[b]+(f===1?'':' × '+f)
  }
 }
 for(let k in sums)evidence[k]='Sum of '+head[fields[k]]+' · column '+(fields[k]+1)
 return {rows:seen.size,sourceRows:ranges.map(([a,b])=>a===b?String(a):a+'–'+b).join(', '),currency:[...currencies][0]||'',account:[...accounts][0]||'',dates:[...dates],value,evidence,warnings}
}
export function verify(csv,claims,previous=''){
 const current=parse(csv), prior=previous?parse(previous):null
 if(prior)for(const k of ['currency','account'])if(prior[k]&&current[k]&&prior[k]!==current[k])fail('Prior and current '+k+' differ.')
 if(!Array.isArray(claims)||claims.length>100)fail('Up to 100 claims per report.')
 let results=claims.map(({metric,amount,change=false,page})=>{
  if(!Object.hasOwn(names,metric))fail('Unknown metric')
  const match=String(amount).trim().match(/^(?:([A-Z]{3})\s+(.+)|(.+?)\s+([A-Z]{3}))$/)
  const iso=match?.[1]||match?.[4]
  if(iso){
   if(change||unit(metric)||['clicks','conversions','impressions'].includes(metric)||iso!==current.currency)fail('Currency mismatch or missing currency code for '+names[metric])
   amount=match[2]||match[3]
  }
  let claimed=number(amount,names[metric],true)
  let str=String(amount).trim(),dp=(str.match(/\.(\d+)/)?.[1]||'').length
  if(dp>8)fail('Use at most eight decimal places for a claim.')
  let u=change?'%':unit(metric)
  if((/%$/.test(str)&&u!=='%')||(/[×x]$/i.test(str)&&u!=='×'))fail('Check units for '+names[metric])
  const symbol=str[0]
  if('€£$'.includes(symbol)&&(u||['clicks','conversions','impressions'].includes(metric)||
    current.currency&&!(symbol==='€'?['EUR']:symbol==='£'?['GBP']:['$','USD','CAD','AUD','NZD','SGD','HKD']).includes(current.currency)))fail('Currency mismatch for '+names[metric])
  const ref=current.value[metric],base=prior?.value[metric]
  let result={metric,change,page,currency:iso,claimed:claimed.toFixed(dp)+u}
  if(ref==null||(change&&(base==null||new D(base).lte(0))))return {...result,status:'unverified',reason:'Missing inputs or non-positive comparison base.'}
  let expected=change?new D(ref).minus(base).div(base).times(100):new D(ref)
  let digits=['clicks','impressions'].includes(metric)&&!change?0:dp
  return {...result,status:expected.toDecimalPlaces(digits).eq(claimed)?'match':'mismatch',expected:expected.toFixed(digits)+u,exact:expected.toSignificantDigits(12).toString()+u,reason:change?'('+ref+' − '+base+') ÷ '+base+' × 100':current.evidence[metric]}
 })
 return {current,prior,results,scope:'Only supplied claims checked, rounded to displayed precision. Independently confirm account, dates, attribution, currencies and aggregation. Source data is not certified.'}
}
const labels={spend:'(?:ad )?spend|cost',revenue:'revenue|conv\\.? value',conversions:'conversions|orders|purchases',clicks:'clicks',impressions:'impressions',cpa:'CPA|cost per (?:acquisition|conversion|order)',roas:'ROAS|return on ad spend',cpc:'CPC|cost per click',ctr:'CTR|click.through rate',cvr:'CVR|conversion rate',cpm:'CPM'}
export function suggest(text){
 let found=[]
 for(const [i,page] of text.split('\f').entries()){
  for(const line of page.split(/\r?\n/)){
   for(const [metric,pattern] of Object.entries(labels)){
    let m=line.match(new RegExp('\\b('+pattern+')\\b\\s*(?:was|of|is|:|=)?\\s*([$£€]?\\s*[+-]?\\d[\\d,]*(?:\\.\\d+)?\\s*[%x×]?)(?![\\w.]*\\w)','i'))
    if(m&&found.length<100){
     const suffix=line.slice(m.index+m[0].length).trimStart().match(/^(USD|BHD|GBP|EUR|JPY|INR|AUD|NZD|SGD|CAD|HKD|CHF|AED|SAR|KWD|OMR|QAR|ZAR|CNY|MXN|BRL)\b/i)
     found.push({metric,amount:m[2].trim().replace(/,$/,'')+(suffix?' '+suffix[1].toUpperCase():''),page:i+1,context:line.slice(0,180)})
    }
   }
  }
 }
 return found
}
