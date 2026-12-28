import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { handleOccupancyRequest } from "./occupancy";
import type { AuthContext, WorkerEnv } from "./types";

// Dados fictícios: modalidade e turmas geradas no D1 local do vitest.
const workerEnv = env as unknown as WorkerEnv;
const actor: AuthContext = {
  userId: "aggregator-breakdown-test-admin",
  email: "worker-test@example.invalid",
  authorized: true,
};

async function callOccupancy(path: string, method = "GET", body?: unknown) {
  const request = new Request(`https://zero3.test/api${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const response = await handleOccupancyRequest(request, workerEnv, actor, path.split("?")[0]!);
  expect(response, `${method} ${path} should resolve to a Worker route`).toBeTruthy();
  return {
    response: response!,
    payload: response!.status === 204 ? null : await response!.json(),
  };
}

describe("occupancy aggregator breakdown (TotalPass, Gympass, ClassPass)", () => {
  it("stores the breakdown, derives the total and keeps legacy totals working", async () => {
    const suffix = crypto.randomUUID();
    const modalityName = `Modalidade agregadores ${suffix}`;
    const modality = await callOccupancy("/occupancy/modalities", "POST", { name: modalityName });
    expect(modality.response.status).toBe(201);
    const base = {
      kind: "daily",
      period: "2026-12-07",
      modalityId: modality.payload.id,
      modalityName,
      startTime: "07:00",
      presences: 20,
      capacity: 24,
    };

    // Total derivado da soma; plataforma ausente conta zero.
    const created = await callOccupancy("/occupancy", "POST", {
      ...base,
      className: `Detalhado ${suffix}`,
      totalPassPresences: 4,
      gympassPresences: 3,
    });
    expect(created.response.status).toBe(201);
    expect(created.payload).toMatchObject({
      aggregatorPresences: 7,
      aggregatorSource: "recorded",
      totalPassPresences: 4,
      gympassPresences: 3,
      classPassPresences: 0,
    });

    // Total enviado diferente da soma é recusado.
    const mismatch = await callOccupancy("/occupancy", "POST", {
      ...base,
      className: `Divergente ${suffix}`,
      aggregatorPresences: 9,
      totalPassPresences: 4,
      gympassPresences: 3,
      classPassPresences: 1,
    });
    expect(mismatch.response.status).toBe(400);

    // A soma continua limitada às presenças.
    const overflow = await callOccupancy("/occupancy", "POST", {
      ...base,
      className: `Excedente ${suffix}`,
      totalPassPresences: 15,
      gympassPresences: 6,
      classPassPresences: 0,
    });
    expect(overflow.response.status).toBe(400);

    // Registro antigo: só o total, sem detalhamento.
    const legacy = await callOccupancy("/occupancy", "POST", {
      ...base,
      className: `Somente total ${suffix}`,
      aggregatorPresences: 5,
    });
    expect(legacy.response.status).toBe(201);
    expect(legacy.payload).toMatchObject({
      aggregatorPresences: 5,
      totalPassPresences: null,
      gympassPresences: null,
      classPassPresences: null,
    });

    // Edição sem campos de agregadores mantém total e detalhamento.
    const untouched = await callOccupancy(`/occupancy/${created.payload.id}`, "PATCH", {
      ...base,
      className: `Detalhado ${suffix}`,
      notes: "Sem mudança de agregadores",
      version: created.payload.version,
    });
    expect(untouched.response.status).toBe(200);
    expect(untouched.payload).toMatchObject({ aggregatorPresences: 7, totalPassPresences: 4, gympassPresences: 3, classPassPresences: 0 });

    // Mesmo total enviado sem plataformas: o detalhamento é preservado.
    const sameTotal = await callOccupancy(`/occupancy/${created.payload.id}`, "PATCH", {
      ...base,
      className: `Detalhado ${suffix}`,
      aggregatorPresences: 7,
      version: untouched.payload.version,
    });
    expect(sameTotal.response.status).toBe(200);
    expect(sameTotal.payload).toMatchObject({ aggregatorPresences: 7, totalPassPresences: 4, gympassPresences: 3, classPassPresences: 0 });

    // Novo detalhamento substitui o anterior.
    const changed = await callOccupancy(`/occupancy/${created.payload.id}`, "PATCH", {
      ...base,
      className: `Detalhado ${suffix}`,
      totalPassPresences: 1,
      gympassPresences: 1,
      classPassPresences: 2,
      version: sameTotal.payload.version,
    });
    expect(changed.response.status).toBe(200);
    expect(changed.payload).toMatchObject({ aggregatorPresences: 4, totalPassPresences: 1, gympassPresences: 1, classPassPresences: 2 });

    // Total diferente sem plataformas: o detalhamento antigo deixa de valer.
    const newTotal = await callOccupancy(`/occupancy/${created.payload.id}`, "PATCH", {
      ...base,
      className: `Detalhado ${suffix}`,
      aggregatorPresences: 6,
      version: changed.payload.version,
    });
    expect(newTotal.response.status).toBe(200);
    expect(newTotal.payload).toMatchObject({ aggregatorPresences: 6, totalPassPresences: null, gympassPresences: null, classPassPresences: null });

    // Nulos explícitos removem o detalhamento mesmo com o total igual.
    const detailedAgain = await callOccupancy(`/occupancy/${created.payload.id}`, "PATCH", {
      ...base,
      className: `Detalhado ${suffix}`,
      totalPassPresences: 2,
      gympassPresences: 2,
      classPassPresences: 2,
      version: newTotal.payload.version,
    });
    expect(detailedAgain.payload).toMatchObject({ aggregatorPresences: 6, classPassPresences: 2 });
    const cleared = await callOccupancy(`/occupancy/${created.payload.id}`, "PATCH", {
      ...base,
      className: `Detalhado ${suffix}`,
      aggregatorPresences: 6,
      totalPassPresences: null,
      gympassPresences: null,
      classPassPresences: null,
      version: detailedAgain.payload.version,
    });
    expect(cleared.response.status).toBe(200);
    expect(cleared.payload).toMatchObject({ aggregatorPresences: 6, totalPassPresences: null, gympassPresences: null, classPassPresences: null });

    // Registro mensal legado (percentual) não aceita detalhamento.
    const monthly = await callOccupancy("/occupancy", "POST", {
      kind: "monthly",
      period: "2026-12",
      modalityId: modality.payload.id,
      modalityName,
      percentage: 70,
      className: `Mensal ${suffix}`,
      totalPassPresences: 2,
    });
    expect(monthly.response.status).toBe(400);

    // A listagem devolve os campos novos para os gráficos e relatórios.
    const listed = await callOccupancy("/occupancy?kind=daily&months=2026-12");
    expect(listed.response.status).toBe(200);
    const mine = (listed.payload as Array<Record<string, unknown>>).filter((row) => row.modalityId === modality.payload.id);
    expect(mine).toHaveLength(2);
    expect(mine.every((row) => "totalPassPresences" in row && "gympassPresences" in row && "classPassPresences" in row)).toBe(true);
  });

  it("enforces the sum in the database even if a write bypasses the API", async () => {
    const suffix = crypto.randomUUID();
    const modalityName = `Modalidade CHECK ${suffix}`;
    const modality = await callOccupancy("/occupancy/modalities", "POST", { name: modalityName });
    const created = await callOccupancy("/occupancy", "POST", {
      kind: "daily",
      period: "2026-12-08",
      modalityId: modality.payload.id,
      modalityName,
      startTime: "08:00",
      presences: 10,
      capacity: 12,
      className: `CHECK ${suffix}`,
      aggregatorPresences: 3,
    });
    expect(created.response.status).toBe(201);
    await expect(
      workerEnv.DB.prepare(
        "UPDATE occupancy_records SET totalpass_presences=1, gympass_presences=1, classpass_presences=0 WHERE id=?",
      ).bind(created.payload.id).run(),
    ).rejects.toThrow();
    await expect(
      workerEnv.DB.prepare("UPDATE occupancy_records SET totalpass_presences=3 WHERE id=?")
        .bind(created.payload.id).run(),
    ).rejects.toThrow();
    const consistent = await workerEnv.DB.prepare(
      "UPDATE occupancy_records SET totalpass_presences=1, gympass_presences=1, classpass_presences=1 WHERE id=?",
    ).bind(created.payload.id).run();
    expect(consistent.meta?.changes).toBe(1);
  });
});
