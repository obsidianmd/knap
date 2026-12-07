import { describe, test, expect } from 'vitest';
import { remove_attr } from '../../src/filters/remove_attr';

describe('remove_attr filter', () => {
	test('removes specified attribute', () => {
		const result = remove_attr('<div class="test" id="example">Content</div>', 'class');
		expect(result).toBe('<div id="example">Content</div>');
	});

	test('removes multiple specified attributes', () => {
		// Use comma-separated format for multiple attributes
		const result = remove_attr('<div class="test" id="example" style="color:red">Content</div>', 'class, style');
		expect(result).toContain('id="example"');
		expect(result).not.toContain('class');
		expect(result).not.toContain('style');
	});

	test.each(['class, style', '"class, style"', '"class", "style"', '("class", "style")'])
		('accepts equivalent argument spelling %s', params => {
			expect(remove_attr('<p class="x" style="y" id="z">text</p>', params))
				.toBe('<p id="z">text</p>');
		});

	test('handles empty string', () => {
		expect(remove_attr('')).toBe('');
	});

	test('handles no matching attributes', () => {
		expect(remove_attr('<div id="test">Content</div>', 'class')).toBe('<div id="test">Content</div>');
	});

	test('preserves unspecified attributes', () => {
		const result = remove_attr('<a href="url" target="_blank">Link</a>', 'target');
		expect(result).toContain('href="url"');
	});

	test('finishes quickly on a long run of whitespace inside a tag', () => {
		const html = '<div id="a"' + ' '.repeat(4000) + '">Content</div>';
		const start = performance.now();
		const result = remove_attr(html, 'class');
		expect(performance.now() - start).toBeLessThan(500);
		expect(result).toContain('Content');
	}, 20000);
});
