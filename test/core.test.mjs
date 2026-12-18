import test from 'node:test'
import assert from 'node:assert/strict'
import {parse,sample,sampleReport,suggest,verify} from '../src/engine.js'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
const status=(metric,amount,csv=sample)=>verify(csv,[{metric,amount}]).results[0].status
test('weighted CPA',()=>{assert.equal(status('cpa','39.29'),'match');assert.equal(status('cpa','35'),'mismatch')})
test('decimal, rounding, ratios',()=>{
 for(let [k,x] of Object.entries({spend:'5500',clicks:'2000',impressions:'60000',revenue:'16500',conversions:'140',cvr:'7%',ctr:'3.33%',cpc:'2.75',roas:'3.00x',cpm:'91.67'}))assert.equal(status(k,x),'match')
 assert.equal(status('spend','0.3','Cost\n0.1\n0.2'),'match')
 assert.equal(status('spend','1.01','Cost,Clicks\n1.005,1'),'match')
})
test('report',()=>{let s=suggest(sampleReport);assert.equal(s.length,6);assert.equal(verify(sample,s).results.filter(x=>x.status==='mismatch').length,2)})
test('comparison',()=>assert.equal(verify(sample,[{metric:'conversions',amount:'12%',change:true}],'Cost,Orders\n5000,125').results[0].status,'match'))
test('zero base, missing fields',()=>{assert.equal(status('cpa','12','Cost,Orders\n50,0'),'unverified');assert.equal(status('roas','0','Cost,Clicks\n20,30'),'unverified')})
test('preamble and total',()=>{let p=parse('Report\nNovember\n'+sample+'\nTotal: All,USD,5500,2000,60000,140,16500');assert.equal(p.rows,2);assert.equal(p.sourceRows,'4–5')})
test('TSV with quoted fields',()=>assert.equal(parse('Cost\tCampaign\n"1,200"\tA').value.spend,'1200'))
for(let [name,csv] of Object.entries({mixed:sample.replace('USD','EUR'),duplicate:sample+'\n'+sample.split('\n')[1],blank:'Cost,Conversions\n5,',separator:'Spend;Clicks\n4,23;5',invalid:'Spend,Spend\n1,2',account:'Cost,Account\n1,A\n2,B'}))test(name,()=>assert.throws(()=>parse(csv)))
test('reject incompatible claims',()=>{assert.throws(()=>status('spend','€5500'));assert.throws(()=>status('spend','5500%'))})
test('MCP stdio and all four tools',async()=>{
 const c=new Client({name:'test',version:'1'})
 try{
 await c.connect(new StdioClientTransport({command:process.execPath,args:['mcp/server.js']}))
 assert.equal((await c.listTools()).tools.length,4)
 const call=async(name,args={})=>(await c.callTool({name,arguments:args})).structuredContent
 assert.equal((await call('demo_report')).results.length,6)
 assert.equal((await call('campaign_totals',{csv:sample})).rows,2)
 assert.equal((await call('suggest_claims',{text:sampleReport})).suggestions.length,6)
 assert.equal((await call('verify_report',{csv:sample,claims:[{metric:'cpa',amount:'35.00'}]})).results[0].expected,'39.29')
 assert.ok((await c.callTool({name:'campaign_totals',arguments:{csv:'broken'}})).isError)
 }finally{await c.close()}
})
test('plural totals and subtotals',()=>{const r=parse('Campaign,Cost,Orders\nOne,25,4\nTotals,25,4\nSubtotal,25,4\nGrand Totals,25,4');assert.equal(r.rows,1);assert.equal(r.value.spend,'25')})
test('preserve report currency suffix and reject wrong currency',()=>{
 assert.equal(status('spend','USD 5500'),'match')
 assert.throws(()=>verify(sample,suggest('Spend: 5500 EUR')),/Currency/)
 assert.equal(verify(sample,suggest('Spend: 5500 USD')).results[0].currency,'USD')
})
