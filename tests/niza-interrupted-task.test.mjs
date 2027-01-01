import test from "node:test";
import assert from "node:assert/strict";
import {checkPausedTask} from "../scripts/check-niza-paused-task.mjs";
test("Pausa y reanudación del coordinador sin reactivar escrituras ni perder recibos",()=>assert.ok(checkPausedTask()>=162));
