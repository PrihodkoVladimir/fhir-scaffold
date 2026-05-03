import type * as fhir4 from 'fhir/r4';

export type SearchParamType = 'string' | 'token' | 'date' | 'reference' | 'quantity' | 'number';

export interface SearchParamDefinition {
  name: string;
  type: SearchParamType;
  extract: (resource: fhir4.Resource) => string[];
  documentation?: string;
}

const ID_PARAM: SearchParamDefinition = {
  name: '_id',
  type: 'token',
  documentation: 'Logical id of this artifact',
  extract: (r) => (r.id ? [r.id] : []),
};

const PATIENT_PARAMS: SearchParamDefinition[] = [
  {
    name: 'family',
    type: 'string',
    documentation: 'A portion of the family name of the patient',
    extract: (r) => {
      const p = r as fhir4.Patient;
      return (p.name ?? []).map((n) => n.family ?? '').filter(Boolean);
    },
  },
  {
    name: 'given',
    type: 'string',
    documentation: 'A portion of the given name of the patient',
    extract: (r) => {
      const p = r as fhir4.Patient;
      return (p.name ?? []).flatMap((n) => n.given ?? []);
    },
  },
  {
    name: 'name',
    type: 'string',
    documentation: 'A server defined search that may match any of the string fields in the HumanName',
    extract: (r) => {
      const p = r as fhir4.Patient;
      return (p.name ?? [])
        .flatMap((n) => [n.family ?? '', ...(n.given ?? []), n.text ?? ''])
        .filter(Boolean);
    },
  },
  {
    name: 'gender',
    type: 'token',
    documentation: 'Gender of the patient',
    extract: (r) => {
      const p = r as fhir4.Patient;
      return p.gender ? [p.gender] : [];
    },
  },
  {
    name: 'birthdate',
    type: 'date',
    documentation: "The patient's date of birth",
    extract: (r) => {
      const p = r as fhir4.Patient;
      return p.birthDate ? [p.birthDate] : [];
    },
  },
  {
    name: 'identifier',
    type: 'token',
    documentation: 'A patient identifier',
    extract: (r) => {
      const p = r as fhir4.Patient;
      return (p.identifier ?? []).map((i) => `${i.system ?? ''}|${i.value ?? ''}`);
    },
  },
  ID_PARAM,
];

const OBSERVATION_PARAMS: SearchParamDefinition[] = [
  {
    name: 'subject',
    type: 'reference',
    documentation: 'The subject that the observation is about',
    extract: (r) => {
      const o = r as fhir4.Observation;
      return o.subject?.reference ? [o.subject.reference] : [];
    },
  },
  {
    name: 'code',
    type: 'token',
    documentation: 'The code of the observation type',
    extract: (r) => {
      const o = r as fhir4.Observation;
      return (o.code?.coding ?? []).map((c) => `${c.system ?? ''}|${c.code ?? ''}`);
    },
  },
  {
    name: 'status',
    type: 'token',
    documentation: 'The status of the observation',
    extract: (r) => {
      const o = r as fhir4.Observation;
      return [o.status];
    },
  },
  {
    name: 'date',
    type: 'date',
    documentation: 'Obtained date/time',
    extract: (r) => {
      const o = r as fhir4.Observation;
      return o.effectiveDateTime ? [o.effectiveDateTime] : [];
    },
  },
  ID_PARAM,
];

export const SEARCH_PARAM_REGISTRY: Record<string, SearchParamDefinition[]> = {
  Patient: PATIENT_PARAMS,
  Observation: OBSERVATION_PARAMS,
};
