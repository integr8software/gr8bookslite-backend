import { withoutAttachmentFileData } from './attachment.util';

describe('withoutAttachmentFileData', () => {
  it('removes only the file data and does not change the original', () => {
    const attachments = [{ id: '1', name: 'a.pdf', size: 3, ocrResult: { status: 'OK' }, dataUrl: 'data:application/pdf;base64,QUJD' }];
    expect(withoutAttachmentFileData(attachments)).toEqual([{ id: '1', name: 'a.pdf', size: 3, ocrResult: { status: 'OK' } }]);
    expect(attachments[0].dataUrl).toBeDefined();
  });

  it('keeps empty and unexpected values as they are', () => {
    expect(withoutAttachmentFileData([])).toEqual([]);
    expect(withoutAttachmentFileData(null)).toBeNull();
    expect(withoutAttachmentFileData(['a.pdf', null])).toEqual(['a.pdf', null]);
  });
});
