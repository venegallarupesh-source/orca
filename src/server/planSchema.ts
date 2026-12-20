import type {
  PlannerAllowedTool,
  PlannerIntentAnalysis,
  PlannerLimitsInfo,
  PlannerTaskInputs,
  PlannerTaskStep,
} from '../types/assistant';

export const ALLOWED_PLANNER_TOOLS: readonly PlannerAllowedTool[] = [
  'list_indian_harbours',
  'get_marine_weather',
  'get_ocean_intelligence',
  'get_pfz_advisory',
] as const;

const ALLOWED_TOOL_SET = new Set<string>(ALLOWED_PLANNER_TOOLS);
const TASK_ID_REGEX = /^[a-zA-Z0-9_-]{1,32}$/;

export const PLANNER_LIMITS: PlannerLimitsInfo = {
  maxTasks: 6,
  maxToolCalls: 6,
  maxReplanRounds: 1,
  maxLlmCalls: 4,
  toolTimeoutMs: 10_000,
  totalTimeoutMs: 50_000,
};

export interface ValidatedPlanPayload {
  analysis: PlannerIntentAnalysis;
  tasks: PlannerTaskStep[];
  waves: string[][];
}

export type PlanValidationResult =
  | { valid: true; plan: ValidatedPlanPayload }
  | { valid: false; errors: string[] };

export interface ValidatedReplanPayload {
  shouldReplan: boolean;
  reason: string;
  tasks: PlannerTaskStep[];
  waves: string[][];
}

export type ReplanValidationResult =
  | { valid: true; replan: ValidatedReplanPayload }
  | { valid: false; errors: string[] };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asBoundedString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function asNullableString(value: unknown, maxLen: number): string | null {
  const s = asBoundedString(value, maxLen);
  return s.length > 0 ? s : null;
}

function sanitizeTaskInputs(
  tool: PlannerAllowedTool,
  rawInputs: unknown,
  hasListDependency: boolean,
  errors: string[],
  taskId: string
): PlannerTaskInputs {
  const rec = asRecord(rawInputs) ?? {};
  const cleaned: PlannerTaskInputs = {};

  if (tool === 'list_indian_harbours') {
    const state = asBoundedString(rec.state, 80);
    if (state) cleaned.state = state;
    if (typeof rec.priorityRegionOnly === 'boolean') {
      cleaned.priorityRegionOnly = rec.priorityRegionOnly;
    }
    return cleaned;
  }

  const harbourId = asBoundedString(rec.harbourId, 64);
  const harbourQuery = asBoundedString(rec.harbourQuery, 80);
  const lat = typeof rec.latitude === 'number' && Number.isFinite(rec.latitude) ? rec.latitude : undefined;
  const lon = typeof rec.longitude === 'number' && Number.isFinite(rec.longitude) ? rec.longitude : undefined;

  if (harbourId) cleaned.harbourId = harbourId;
  if (harbourQuery) cleaned.harbourQuery = harbourQuery;

  if (lat !== undefined || lon !== undefined) {
    if (lat === undefined || lon === undefined) {
      errors.push(`Task "${taskId}" must provide both latitude and longitude together.`);
    } else if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      errors.push(`Task "${taskId}" coordinates out of range (lat -90..90, lon -180..180).`);
    } else {
      cleaned.latitude = lat;
      cleaned.longitude = lon;
    }
  }

  if (tool === 'get_pfz_advisory') {
    if (!cleaned.harbourId && !cleaned.harbourQuery && !hasListDependency) {
      errors.push(`Task "${taskId}" (get_pfz_advisory) requires harbourId or a list_indian_harbours dependency.`);
    }
  } else {
    const hasLocation =
      Boolean(cleaned.harbourId) ||
      Boolean(cleaned.harbourQuery) ||
      (cleaned.latitude !== undefined && cleaned.longitude !== undefined) ||
      hasListDependency;
    if (!hasLocation) {
      errors.push(
        `Task "${taskId}" (${tool}) requires harbourId, latitude+longitude, or a list_indian_harbours dependency.`
      );
    }
  }

  return cleaned;
}

/**
 * Validates task array structure, tool allowlist, unique IDs, per-tool inputs,
 * and computes topological execution waves (rejecting missing deps and cycles).
 */
export function validateTaskGraph(
  rawTasks: unknown,
  maxTasks: number = PLANNER_LIMITS.maxTasks,
  existingTaskIds: Set<string> = new Set()
): { valid: true; tasks: PlannerTaskStep[]; waves: string[][] } | { valid: false; errors: string[] } {
  const errors: string[] = [];

  if (!Array.isArray(rawTasks)) {
    return { valid: false, errors: ['"tasks" must be an array.'] };
  }

  if (rawTasks.length > maxTasks) {
    return {
      valid: false,
      errors: [`Plan contains ${rawTasks.length} tasks, exceeding the maximum limit of ${maxTasks}.`],
    };
  }

  const seenIds = new Set<string>();
  const rawTaskById = new Map<string, Record<string, unknown>>();
  const toolById = new Map<string, PlannerAllowedTool>();

  for (let i = 0; i < rawTasks.length; i++) {
    const rec = asRecord(rawTasks[i]);
    if (!rec) {
      errors.push(`Task at index ${i} must be an object.`);
      continue;
    }

    const id = asBoundedString(rec.id, 32);
    if (!id || !TASK_ID_REGEX.test(id)) {
      errors.push(`Task at index ${i} has invalid id "${id}". Use 1–32 alphanumeric, "_" or "-" characters.`);
      continue;
    }
    if (seenIds.has(id) || existingTaskIds.has(id)) {
      errors.push(`Duplicate task id "${id}".`);
      continue;
    }

    const toolName = asBoundedString(rec.tool, 64);
    if (!ALLOWED_TOOL_SET.has(toolName)) {
      errors.push(`Task "${id}" references disallowed or unknown tool "${toolName}".`);
      continue;
    }

    seenIds.add(id);
    rawTaskById.set(id, rec);
    toolById.set(id, toolName as PlannerAllowedTool);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const tasks: PlannerTaskStep[] = [];

  for (const [id, rec] of rawTaskById.entries()) {
    const tool = toolById.get(id)!;
    const rawDeps = Array.isArray(rec.dependsOn) ? rec.dependsOn : [];
    const dependsOn: string[] = [];

    for (const dep of rawDeps) {
      const depId = asBoundedString(dep, 32);
      if (!depId) continue;
      if (depId === id) {
        errors.push(`Task "${id}" cannot depend on itself.`);
        continue;
      }
      if (!seenIds.has(depId) && !existingTaskIds.has(depId)) {
        errors.push(`Task "${id}" depends on unknown task "${depId}".`);
        continue;
      }
      if (!dependsOn.includes(depId)) {
        dependsOn.push(depId);
      }
    }

    const hasListDependency = dependsOn.some((depId) => toolById.get(depId) === 'list_indian_harbours');
    const inputs = sanitizeTaskInputs(tool, rec.inputs, hasListDependency, errors, id);
    const label = asBoundedString(rec.label, 80) || tool;
    const purpose = asBoundedString(rec.purpose, 200) || `Execute ${tool}`;
    const expectedOutput = asBoundedString(rec.expectedOutput, 160) || 'Verified tool output JSON';

    tasks.push({
      id,
      tool,
      label,
      purpose,
      dependsOn,
      inputs,
      expectedOutput,
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Topological sort (Kahn's algorithm) producing parallelizable waves & detecting cycles
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const task of tasks) {
    // Only count in-plan dependencies (dependencies already completed in prior round are satisfied)
    const inPlanDeps = task.dependsOn.filter((d) => seenIds.has(d));
    inDegree.set(task.id, inPlanDeps.length);
    for (const d of inPlanDeps) {
      const list = dependents.get(d) ?? [];
      list.push(task.id);
      dependents.set(d, list);
    }
  }

  const waves: string[][] = [];
  let remaining = new Set<string>(tasks.map((t) => t.id));

  while (remaining.size > 0) {
    const wave: string[] = [];
    for (const id of remaining) {
      if ((inDegree.get(id) ?? 0) === 0) {
        wave.push(id);
      }
    }
    if (wave.length === 0) {
      return {
        valid: false,
        errors: ['Execution plan contains a cyclic dependency among tasks.'],
      };
    }
    waves.push(wave);
    for (const id of wave) {
      remaining.delete(id);
      for (const child of dependents.get(id) ?? []) {
        inDegree.set(child, (inDegree.get(child) ?? 0) - 1);
      }
    }
  }

  return { valid: true, tasks, waves };
}

export function validateExecutionPlan(
  raw: unknown,
  maxTasks: number = PLANNER_LIMITS.maxTasks
): PlanValidationResult {
  const root = asRecord(raw);
  if (!root) {
    return { valid: false, errors: ['Planner response must be a JSON object.'] };
  }

  const analysisRec = asRecord(root.analysis);
  if (!analysisRec) {
    return { valid: false, errors: ['Missing "analysis" object in planner response.'] };
  }

  const clarificationQuestions = Array.isArray(analysisRec.clarificationQuestions)
    ? analysisRec.clarificationQuestions
        .map((q) => asBoundedString(q, 240))
        .filter((q) => q.length > 0)
        .slice(0, 3)
    : [];

  const analysis: PlannerIntentAnalysis = {
    intent: asBoundedString(analysisRec.intent, 120) || 'General marine inquiry',
    requiresLiveData: analysisRec.requiresLiveData === true,
    language: asBoundedString(analysisRec.language, 40) || 'en',
    requestedLocation: asNullableString(analysisRec.requestedLocation, 120),
    timeWindow: asNullableString(analysisRec.timeWindow, 100),
    vesselContext: asNullableString(analysisRec.vesselContext, 160),
    missionPurpose: asNullableString(analysisRec.missionPurpose, 160),
    missingCriticalInfo: analysisRec.missingCriticalInfo === true,
    clarificationQuestions,
  };

  const graph = validateTaskGraph(root.tasks, maxTasks);
  if (!graph.valid) {
    return graph;
  }

  if (analysis.missingCriticalInfo && analysis.clarificationQuestions.length === 0) {
    analysis.clarificationQuestions = [
      'Which harbour, coastal town, or latitude/longitude coordinates should I check?',
    ];
  }

  return {
    valid: true,
    plan: {
      analysis,
      tasks: graph.tasks,
      waves: graph.waves,
    },
  };
}

export function validateReplan(
  raw: unknown,
  maxNewTasks: number,
  existingTaskIds: Set<string>
): ReplanValidationResult {
  const root = asRecord(raw);
  if (!root) {
    return { valid: false, errors: ['Replan response must be a JSON object.'] };
  }

  const shouldReplan = root.shouldReplan === true;
  const reason = asBoundedString(root.reason, 240) || 'Evaluated execution results.';

  if (!shouldReplan) {
    return {
      valid: true,
      replan: { shouldReplan: false, reason, tasks: [], waves: [] },
    };
  }

  if (maxNewTasks <= 0) {
    return {
      valid: true,
      replan: {
        shouldReplan: false,
        reason: 'Tool call budget exhausted; skipping further replanning.',
        tasks: [],
        waves: [],
      },
    };
  }

  const graph = validateTaskGraph(root.tasks, maxNewTasks, existingTaskIds);
  if (!graph.valid) {
    return graph;
  }

  return {
    valid: true,
    replan: {
      shouldReplan: graph.tasks.length > 0,
      reason,
      tasks: graph.tasks,
      waves: graph.waves,
    },
  };
}

/**
 * Safely parses JSON from a model output string, stripping optional markdown fences.
 */
export function parseJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}
