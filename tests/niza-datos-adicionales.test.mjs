import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareLivePatientIntake, newPatientGuide, parseNewPatientSkip, livePatientFunctions } from '../lib/live-patient-intake.ts';
import { liveProfilePatch, normalizeLiveProfileValue } from '../lib/live-patient-profile.ts';
const base={name:'Persona Ficticia',rut:'12.345.678-5',phone:'+56912345678',birthDate:'1980-01-01'};
test('la guía recorre los cinco datos adicionales y permite saltarlos',()=>{
  let draft={...base};
  for(const [key,value] of [['gender','Femenino'],['maritalStatus','Soltero/a'],['occupation','Profesora'],['nationality','Chileno/a'],['education','Universitaria']]){
    assert.equal(newPatientGuide(draft).asking,key); draft={...draft,[key]:value};
  }
  assert.equal(newPatientGuide(draft).asking,'email');
  assert.deepEqual(parseNewPatientSkip(['gender','maritalStatus','nationality','education']),['gender','maritalStatus','nationality','education']);
  assert.equal(newPatientGuide(base,['gender','maritalStatus','occupation','nationality','education']).asking,'email');
  assert.equal(newPatientGuide(base).canSave,true);
});
test('normaliza opciones declaradas y nunca inventa información',()=>{
  const {fields,problems}=prepareLivePatientIntake({gender:'mujer',maritalStatus:'casada',occupation:'profesora',nationality:'chilena',education:'educación media'},'2026-12-12');
  assert.deepEqual(liveProfilePatch(fields),{gender:'Femenino',maritalStatus:'Casado/a',occupation:'profesora',nationality:'Chileno/a',education:'Media'});
  assert.equal(problems.length,0);
  assert.equal(normalizeLiveProfileValue('education','no sé'),null);
  assert.deepEqual(liveProfilePatch(prepareLivePatientIntake({name:'Persona Ficticia'},'2026-12-12').fields),{});
  for(const key of ['gender','maritalStatus','occupation','nationality','education'])assert.ok(livePatientFunctions[0].parameters.properties[key]);
});
test('edición de ficha usa guía acotada a datos adicionales y guarda los valores reales',()=>{
  const ui=readFileSync(new URL('../lib/live-ui.ts',import.meta.url),'utf8');
  const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
  assert.match(ui,/args.section === "datos_adicionales"/);
  assert.match(ui,/element.closest\("\[data-testid=patient-edit-profile\]"\)/);
  assert.match(ui,/normalizeLiveProfileValue\(profileKey, item.text\)/);
  assert.match(page,/payload.profile=\{\.\.\.emptyProfile\(\),\.\.\.\(currentPatient.profile\?\?\{\}\),\.\.\.extras/);
  assert.match(page,/changeProfile\(extras\)/);
});
