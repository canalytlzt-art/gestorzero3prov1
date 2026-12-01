/** SOMENTE PRÉVIA LOCAL: substitui @clerk/react/internal (ver clerk-shim.tsx). */
export function publishableKeyFromHost(_host: string, key?: string): string {
  return key || 'pk_demo_local_preview';
}
