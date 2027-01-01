import { describe, expect, test, vi } from 'vitest';
import { createEngine } from '../../src/engine';
import { applyFiltersWithRegistry, standardFilters } from '../../src/filters';
import { extract, validateExtractParams } from '../../src/filters/extract';

const engine = createEngine({ filters: standardFilters });

describe('extract filter', () => {
	test.each([
		['prefix ID:42 suffix', '"/ID:(\\d+)/"', 'ID:42'],
		['prefix ID:42 suffix', '"/ID:(\\d+)/":"$1"', '42'],
		['id:42 ID:43', '"/ID:(?<id>\\d+)/gi":"$<id>"', '42'],
		['prefix only', '"/ID:(\\d+)/":"$1"', ''],
		['prefix ID: suffix', '"/ID:(\\d*)/":"$1"', ''],
		['prefix ID: suffix', '"/ID:(\\d+)?/":"$1"', ''],
		['prefix ID:42 suffix', '"/ID:(\\d+)/":"$2"', ''],
	])('extracts from %j with %s', (input, param, expected) => {
		expect(extract(input, param)).toBe(expected);
	});

	test('validates filter parameters', () => {
		expect(validateExtractParams('"/x/":"$&"').valid).toBe(true);
		expect(validateExtractParams('"x":"$1"').valid).toBe(false);
		expect(validateExtractParams('"/x/":"prefix $1"').valid).toBe(false);
	});

	test('honors the engine regex policy and output limit hook', () => {
		expect(() => extract('123', '"/\\d+/"', { variables: {}, allowRegex: false })).toThrow('Regex extraction is disabled');
		const checkLength = vi.fn();
		expect(extract('id:123', '"/\\d+/"', { variables: {}, checkLength })).toBe('123');
		expect(checkLength).toHaveBeenCalledWith(3);
	});

	test('warns and returns empty output for an invalid regular expression', async () => {
		const result = await engine.render('{{value|extract:"/(/"}}', { variables: { value: 'abc' } });
		expect(result.output).toBe('');
		expect(result.errors).toHaveLength(0);
		expect(result.warnings).toEqual([expect.objectContaining({ code: 'INVALID_FILTER_INPUT' })]);
	});

	test('renders extraction between replacements', async () => {
		const result = await engine.render('{{value|replace:"ticket=":"ID:"|extract:"/ID:(\\d+)/":"$1"|replace:"42":"done"}}', {
			variables: { value: 'prefix ticket=42 suffix' },
		});
		expect(result.errors).toHaveLength(0);
		expect(result.output).toBe('done');
	});
	test.each([
		['Pronunciation: alpha\nnext', 'alpha'],
		['Pronunciation: \nnext', ''],
		['No pronunciation here\nnext', ''],
	])('handles the parenthesized #589 pattern for %j in both entry points', async (value, output) => {
		const filter = 'extract:("/.*Pronunciation: (.*?)(\\n.*){1,}/gms":"$1")';
		const context = { variables: { value } };
		expect(await engine.render('{{value|' + filter + '}}', context)).toEqual({ output, errors: [], warnings: [] });
		expect(applyFiltersWithRegistry(value, filter, standardFilters, context)).toBe(output);
	});

	test.each([
		['("/foo/i")', 'FOO', 'FOO'],
		['("/a:b/":"$&")', 'a:b', 'a:b'],
		["'/\"(a:b)\"/':'$1'", '"a:b"', 'a:b'],
		['"/\\"([^\\"]+)\\"/":"$1"', '"abc"', 'abc'],
		['"/a\\|b/"', 'a|b', 'a|b'],
		['"/a\\/b/":"$&"', 'a/b', 'a/b'],
		['"/a[/]b/"', 'a/b', 'a/b'],
		['"/(?<id>\\d+)/":"$<missing>"', '42', ''],
		['"/(\\d+)/":"$01"', '42', '42'],
		['"/\\d+/y"', '42x', '42'],
		['"/\\d+/y"', 'x42', ''],
	])('renders %s', async (param, value, output) => {
		expect(await engine.render('{{value|extract:' + param + '}}', { variables: { value } }))
			.toEqual({ output, errors: [], warnings: [] });
	});

	test('handles a bare regex containing a colon in the synchronous chain', () => {
		expect(applyFiltersWithRegistry('prefix a:b suffix', 'extract:/a:b/:"$&"', standardFilters, { variables: {} }))
			.toBe('a:b');
	});

	test.each([
		['pattern', '/foo/i', 'FOO', 'FOO'],
		['(pattern, selector)', '/a:(\\d+)/', 'a:42', '42'],
	])('evaluates dynamic extract arguments %s', async (args, pattern, value, output) => {
		const result = await engine.render('{{value|extract:' + args + '}}', {
			variables: { value, pattern, selector: '$1' },
		});
		expect(result).toEqual({ output, errors: [], warnings: [] });
	});

	test('reports an invalid dynamic argument and rejects invalid selectors', async () => {
		const result = await engine.render('{{value|extract:pattern}}', {
			variables: { value: 'abc', pattern: 'abc' },
		});
		expect(result.errors).toEqual([expect.objectContaining({ code: 'INVALID_FILTER_ARGUMENTS' })]);
		for (const selector of ['$0', '$<>']) {
			expect(validateExtractParams('"/a/":"' + selector + '"').valid).toBe(false);
		}
	});

	test('treats null from an upstream filter as empty in both entry points', async () => {
		const filter = 'first|extract:"/\\w+/"';
		const context = { variables: { items: [] } };
		expect(await engine.render('{{items|' + filter + '}}', context)).toEqual({ output: '', errors: [], warnings: [] });
		expect(applyFiltersWithRegistry([], filter, standardFilters, context)).toBe('');
	});

	test('preserves regex escapes when a property decoder supplies a literal newline', async () => {
		const filter = 'extract:("/.*Pronunciation:(\\w*?)(\n.*){1,}/gms":"$1")';
		const context = { variables: { value: 'Pronunciation:alpha\nnext' } };
		expect(await engine.render('{{value|' + filter + '}}', context))
			.toEqual({ output: 'alpha', errors: [], warnings: [] });
		expect(applyFiltersWithRegistry(context.variables.value, filter, standardFilters, context)).toBe('alpha');
	});

	test('ignores a delimiter-like escaped slash followed by flags, a quote, and a comma', async () => {
		const filter = String.raw`extract:('/href="\/img",id=(\d+)/':"$1")`;
		const context = { variables: { value: 'href="/img",id=42' } };
		expect(await engine.render('{{value|' + filter + '}}', context))
			.toEqual({ output: '42', errors: [], warnings: [] });
		expect(applyFiltersWithRegistry(context.variables.value, filter, standardFilters, context)).toBe('42');
	});

	test.each([
		['value %}{{input', '[ ]'],
		['value %}\n  {{input', '[   ]'],
		['value -%}{{input', '[]'],
		['value-%}{{input', '[]'],
		['value|lower-%}{{input', '[]'],
		['value -%}{% set input = value %}{{input', '[ ]'],
	])('handles a space-only capture after %j', async (boundary, output) => {
		const template = '[{% set input = ' + boundary + '|extract:"/( +)/":"$1"}}]';
		expect(await engine.render(template, { variables: { value: 'x y' } }))
			.toEqual({ output, errors: [], warnings: [] });
	});
});
