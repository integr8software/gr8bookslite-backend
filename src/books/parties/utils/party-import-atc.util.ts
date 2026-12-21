import { PartyClassification } from '#gr8neo/prisma/books';

export type PartyImportAtcOption = {
  officialAtcCode: string | null;
  taxCode: string;
  taxAlias: string | null;
  atc: string | null;
  taxDescription: string;
  natureOfIncome: string | null;
};

const ignoredWords = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to']);

function words(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word && !ignoredWords.has(word));
}

function codeKey(value: string) {
  return value.toUpperCase().replace(/[\s-]+/g, '');
}

function formatCode(code: string) {
  return code.startsWith('MC') ? code : `${code.slice(0, 2)} ${code.slice(2)}`;
}

export function resolvePartyImportAtc(value: string | null | undefined, classification: PartyClassification, options: PartyImportAtcOption[]): string {
  const input = value?.trim() ?? '';
  if (!input) return '';
  const catalog = options.flatMap((option) => {
    const code = codeKey(option.officialAtcCode ?? '');
    return /^(W[BCIV]|MC)\d{3}$/.test(code) ? [{ option, code }] : [];
  });
  const uniqueCode = (matches: typeof catalog) => {
    const codes = [...new Set(matches.map(({ code }) => code))];
    return codes.length === 1 ? formatCode(codes[0]) : '';
  };

  const explicitCodes = [...input.matchAll(/\b(W[BCIV]|MC)[\s-]*(\d{1,3})\b/gi)];
  if (new Set(explicitCodes.map((match) => match[1].toUpperCase() + match[2].padStart(3, '0'))).size > 1) return '';
  const explicit = explicitCodes[0];
  if (explicit) {
    const prefix = explicit[1].toUpperCase();
    const digits = explicit[2];
    const exact = catalog.filter(({ code }) => code === prefix + digits.padStart(3, '0'));
    if (exact.length) return uniqueCode(exact);
    return digits.length < 3 ? uniqueCode(catalog.filter(({ code }) => code.startsWith(prefix + digits))) : '';
  }

  const eligible = catalog.filter(({ code }) => (classification === PartyClassification.INDIVIDUAL ? !code.startsWith('WC') : !code.startsWith('WI')));
  const key = words(input).join(' ');
  if (!key) return '';
  const aliases = (option: PartyImportAtcOption) => [
    option.taxCode,
    option.taxAlias ?? '',
    option.atc ?? '',
    option.taxDescription,
    option.natureOfIncome ?? '',
  ];
  const exact = eligible.filter(({ option }) => aliases(option).some((alias) => words(alias).join(' ') === key));
  if (exact.length) return uniqueCode(exact);

  const inputWords = words(input);
  // A shortened description must contain meaningful words, with every word
  // present (or a prefix of a word) in the same catalog description.
  if (inputWords.some((word) => word.length < 3)) return '';
  const matchingDescriptions = (option: PartyImportAtcOption) =>
    [option.natureOfIncome ?? '', option.taxDescription]
      .map(words)
      .filter((candidate) => inputWords.every((word) => candidate.some((part) => part.startsWith(word))));
  const close = eligible.filter(({ option }) => matchingDescriptions(option).some((candidate) => candidate.length <= inputWords.length + 1));
  if (close.length) return uniqueCode(close);

  const related = eligible.filter(({ option }) => matchingDescriptions(option).length > 0);
  return uniqueCode(related);
}
