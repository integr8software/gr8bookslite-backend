import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AnalyzeProjectImportResponseDto, ProjectImportField } from './dto/analyze-project-import.dto';

const FIELDS: ProjectImportField[] = ['projectName', 'projectBudget', 'address', 'description', 'status'];
const ALIASES: Record<ProjectImportField, string[]> = {
  projectName: ['project name', 'name of project', 'project title', 'title', 'name'],
  projectBudget: ['project budget', 'budget', 'budget amount', 'amount', 'estimated cost', 'cost'],
  address: ['address', 'project address', 'location', 'project location', 'site'],
  description: ['description', 'project description', 'details', 'notes', 'remarks'],
  status: ['status', 'project status', 'active status'],
};

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export function suggestProjectImportMapping(headers: string[]): (ProjectImportField | null)[] {
  const used = new Set<ProjectImportField>();
  return headers.map((header) => {
    const field = FIELDS.find((candidate) => [candidate, ...ALIASES[candidate]].some((alias) => normalize(alias) === normalize(header)));
    if (!field || used.has(field)) return null;
    used.add(field);
    return field;
  });
}

@Injectable()
export class ProjectImportAnalysisService {
  private readonly logger = new Logger(ProjectImportAnalysisService.name);

  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, headers: string[]): Promise<AnalyzeProjectImportResponseDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'PJM', PermissionAction.CREATE, 'You do not have permission to import projects.');

    const mapping = suggestProjectImportMapping(headers);
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || mapping.every((field) => field !== null)) return { assistance: 'rules', mapping };

    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8_000),
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: 'Map project import column headers to exactly one of projectName, projectBudget, address, description, status, or null. Return a JSON array in the same order as the headers. Use null for uncertain, unrelated, code, or ID columns. Do not invent fields. No rows or project data are provided.',
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(headers) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      if (!response.ok) return { assistance: 'rules', mapping };
      const payload = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      const suggestions: unknown = text ? JSON.parse(text) : null;
      if (!Array.isArray(suggestions) || suggestions.length !== headers.length) return { assistance: 'rules', mapping };

      const used = new Set(mapping.filter((field): field is ProjectImportField => field !== null));
      const result = mapping.map((field, index) => {
        if (field) return field;
        const suggestion = suggestions[index];
        if (typeof suggestion !== 'string' || !FIELDS.includes(suggestion as ProjectImportField)) return null;
        const candidate = suggestion as ProjectImportField;
        if (used.has(candidate)) return null;
        used.add(candidate);
        return candidate;
      });
      return { assistance: 'ai', mapping: result };
    } catch (error) {
      this.logger.warn(`Project import AI mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules', mapping };
    }
  }
}
