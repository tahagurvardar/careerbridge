// Minimal typings for the parts of autocannon used by scripts/load-test.ts.
declare module "autocannon" {
  export interface AutocannonResult {
    duration: number;
    errors: number;
    timeouts: number;
    non2xx: number;
    "1xx": number;
    "2xx": number;
    "3xx": number;
    "4xx": number;
    "5xx": number;
    latency: {
      average: number;
      p50: number;
      p90: number;
      p97_5: number;
      p99: number;
      max: number;
    };
    requests: { average: number; total: number };
    throughput: { average: number };
  }
  export interface AutocannonOptions {
    url: string;
    connections: number;
    duration: number;
    pipelining?: number;
    timeout?: number;
    headers?: Record<string, string>;
  }
  export default function autocannon(
    options: AutocannonOptions,
  ): Promise<AutocannonResult>;
}
