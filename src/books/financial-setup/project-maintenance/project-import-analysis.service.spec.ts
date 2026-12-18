import { AppRole } from '../../../common/enums/app-role.enum';
import { ProjectImportAnalysisService, suggestProjectImportMapping } from './project-import-analysis.service';

const user = { companyId: 11, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as never;

describe('ProjectImportAnalysisService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('maps reordered known headers and leaves unrelated columns alone', () => {
    expect(suggestProjectImportMapping(['Location', 'Budget Amount', 'Project Title', 'Internal ID', 'Status'])).toEqual([
      'address',
      'projectBudget',
      'projectName',
      null,
      'status',
    ]);
  });

  it('returns rule suggestions when AI is not configured', async () => {
    const service = new ProjectImportAnalysisService({ assertCompanyAccess: jest.fn() } as never, { get: jest.fn().mockReturnValue(undefined) } as never);
    const fetchSpy = jest.spyOn(global, 'fetch');

    await expect(service.analyze(user, ['Project Name', 'Custom Field'])).resolves.toEqual({
      assistance: 'rules',
      mapping: ['projectName', null],
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('accepts only distinct known fields from AI and sends headers only', async () => {
    const service = new ProjectImportAnalysisService({ assertCompanyAccess: jest.fn() } as never, { get: jest.fn().mockReturnValue('test-key') } as never);
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(['projectName', 'projectBudget', 'projectName', 'clientId']) }] } }] }),
    } as never);

    await expect(service.analyze(user, ['Project Name', 'Funding', 'Duplicate', 'Private ID'])).resolves.toEqual({
      assistance: 'ai',
      mapping: ['projectName', 'projectBudget', null, null],
    });
    const request = fetchSpy.mock.calls[0][1];
    expect(JSON.stringify(request?.body)).toContain('Funding');
    expect(JSON.stringify(request?.body)).not.toContain('sampleRows');
  });

  it('does not call AI for a user without create access', async () => {
    const service = new ProjectImportAnalysisService({ assertCompanyAccess: jest.fn() } as never, { get: jest.fn().mockReturnValue('test-key') } as never);
    const fetchSpy = jest.spyOn(global, 'fetch');
    await expect(service.analyze({ companyId: 11, id: 2, role: AppRole.USER, permissions: [] } as never, ['Unknown'])).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to rules when the AI provider fails', async () => {
    const service = new ProjectImportAnalysisService({ assertCompanyAccess: jest.fn() } as never, { get: jest.fn().mockReturnValue('test-key') } as never);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('provider unavailable'));

    await expect(service.analyze(user, ['Project Name', 'Unknown'])).resolves.toEqual({
      assistance: 'rules',
      mapping: ['projectName', null],
    });
  });
});
