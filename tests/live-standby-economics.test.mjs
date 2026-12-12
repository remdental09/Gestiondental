import test from "node:test";
import assert from "node:assert/strict";
import {compareStandby} from "../lib/live-standby-economics.ts";
test("no reactivation or no extra duration means close is cheaper",()=>{
 for(const r of [{reconnectExtraSeconds:0,reconnectProbability:1},{reconnectExtraSeconds:15,reconnectProbability:0}]){
 const x=compareStandby({gapSeconds:10,activePrefixSeconds:5,...r});assert.equal(x.cheaper,"close");assert.equal(x.closeUsd,0);
 }
});
test("standby can win for short gaps only under explicit reconnect assumptions",()=>{
 const x=compareStandby({gapSeconds:15,activePrefixSeconds:5,reconnectExtraSeconds:15,reconnectProbability:1});
 assert.equal(x.cheaper,"standby");assert.ok(Math.abs(x.standbyUsd-.0075)<1e-9);
 const y=compareStandby({gapSeconds:60,activePrefixSeconds:5,reconnectExtraSeconds:15,reconnectProbability:1});
 assert.equal(y.cheaper,"close");
});
test("all active time before the idle timeout counts",()=>{
 const x=compareStandby({gapSeconds:2,activePrefixSeconds:5,reconnectExtraSeconds:0,reconnectProbability:1});assert.equal(x.standbyUsd,2*.05/60);
});
test("reject invalid assumptions",()=>assert.throws(()=>compareStandby({gapSeconds:10,activePrefixSeconds:5,reconnectExtraSeconds:15,reconnectProbability:2}),RangeError));
