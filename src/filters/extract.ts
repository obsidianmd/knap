import { TemplateRuntimeError } from '../errors';
import type { ParamValidationResult } from '../filters';
import { parseRegexPattern, unquoteParamToken, unwrapParamList } from '../parser-utils';
import type { FilterContext } from '../types';
import { errorMessage, reportFilterWarning } from './warnings';

const extractArguments = /^(["']?)(\/(?:\\.|[^\\])+?\/[gimsuy]*)\1(?:\s*[:,]\s*(.+))?$/s;
const captureSelector = /^\$(?:&|0[1-9]|[1-9]\d?|<[^<>]+>)$/;

function parseExtractParams(param: string | undefined) {
	if (!param) return null;
	// Match the regex delimiter before looking for a separator. Rendered
	// arguments can contain colons, commas, and decoded quotes in the pattern.
	const tokens = extractArguments.exec(unwrapParamList(param));
	if (!tokens) return null;
	// A host can decode line breaks in the property template before rendering.
	const regex = parseRegexPattern(tokens[2].replace(/\r/g, '\\r').replace(/\n/g, '\\n'));
	const capture = tokens[3] === undefined ? '$&' : unquoteParamToken(tokens[3]);
	if (!regex || !captureSelector.test(capture)) return null;
	return { regex, capture };
}

export function validateExtractParams(param: string | undefined): ParamValidationResult {
	return parseExtractParams(param)
		? { valid: true }
		: { valid: false, error: 'requires a slash-delimited regex and optional capture selector (e.g., extract:"/(item)/":"$1")' };
}

export function extract(value: string, param?: string, context?: FilterContext): string {
	const args = parseExtractParams(param);
	if (!args) return '';
	if (context?.allowRegex === false) {
		throw new TemplateRuntimeError('Regex extraction is disabled', 'INVALID_FILTER_ARGUMENTS');
	}

	if (context?.rawValue === null) return '';

	let regex: RegExp;
	try {
		regex = new RegExp(args.regex.pattern, args.regex.flags);
	} catch (error) {
		reportFilterWarning(context, 'Invalid regular expression: ' + errorMessage(error), 'INVALID_FILTER_INPUT');
		return '';
	}

	const match = regex.exec(value);
	if (!match) return '';

	const { capture } = args;
	let result: string | undefined;
	if (capture === '$&') {
		result = match[0];
	} else if (capture.startsWith('$<')) {
		result = match.groups?.[capture.slice(2, -1)];
	} else {
		result = match[Number(capture.slice(1))];
	}
	context?.checkLength?.(result?.length ?? 0);
	return result ?? '';
}
