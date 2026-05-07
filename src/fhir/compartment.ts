import { type ResourceStore } from './ResourceStore';

export type CompartmentResult = 'allowed' | 'denied' | 'not-found';

export interface CompartmentChecker {
  isCompartmentResource(resourceType: string): boolean;
  getSearchFilter(resourceType: string, patientId: string): { param: string; value: string };
  checkAccess(resourceType: string, id: string, patientId: string): Promise<CompartmentResult>;
}

const PATIENT_COMPARTMENT: Record<string, string> = {
  Patient: '_id',
  Observation: 'subject',
  Condition: 'subject',
  MedicationRequest: 'subject',
  Encounter: 'subject',
  DiagnosticReport: 'subject',
  Procedure: 'subject',
  AllergyIntolerance: 'patient',
  Immunization: 'patient',
  CarePlan: 'subject',
};

export class FhirCompartmentChecker implements CompartmentChecker {
  constructor(private readonly store: ResourceStore) {}

  isCompartmentResource(resourceType: string): boolean {
    return resourceType in PATIENT_COMPARTMENT;
  }

  getSearchFilter(resourceType: string, patientId: string): { param: string; value: string } {
    const param = PATIENT_COMPARTMENT[resourceType] ?? '_id';
    const value = param === '_id' ? patientId : `Patient/${patientId}`;
    return { param, value };
  }

  async checkAccess(resourceType: string, id: string, patientId: string): Promise<CompartmentResult> {
    if (resourceType === 'Patient') {
      return id === patientId ? 'allowed' : 'denied';
    }

    const filterParam = PATIENT_COMPARTMENT[resourceType];
    if (!filterParam) {
      return 'denied';
    }

    const readResult = this.store.read(resourceType, id);
    if (readResult.isErr()) {
      return 'not-found';
    }

    const resource = readResult.value as unknown as Record<string, unknown>;
    const ref = resource[filterParam] as { reference?: string } | undefined;
    const refId = ref?.reference;
    if (refId === `Patient/${patientId}` || refId === patientId) {
      return 'allowed';
    }
    return 'denied';
  }
}
