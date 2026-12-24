// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"fmt"
	"strings"
)

// indentStep is the YAML indentation of one nesting level.
const indentStep = 2

type kind int

const (
	kindScalar kind = iota
	kindNull
	kindMap
	kindList
)

// node is one value of the workflow tree.
type node struct {
	kind     kind
	comment  string   // a #comment field: YAML comment lines above the value
	text     string   // scalar text
	isString bool     // string scalars take the quoting rules in scalarText
	keys     []string // map keys, in source order
	vals     []*node  // map values, parallel to keys
	items    []*node  // list items
}

// writer accumulates the rendered document, one line at a time.
type writer struct {
	b strings.Builder
}

// line writes s, which carries its own indentation, as one line. An empty s
// writes a bare newline, so blank lines carry no trailing spaces.
func (w *writer) line(s string) {
	w.b.WriteString(s)
	w.b.WriteByte('\n')
}

// comment writes text as YAML comment lines at column indent.
func (w *writer) comment(indent int, text string) {
	for _, l := range strings.Split(text, "\n") {
		w.line(spaces(indent) + "# " + l)
	}
}

// renderDocument renders the top-level map. Top-level keys are separated by a
// blank line; nested keys are not.
func renderDocument(root *node) ([]byte, error) {
	if root.kind != kindMap {
		return nil, fmt.Errorf("workflow is not a map")
	}
	w := &writer{}
	for i, key := range root.keys {
		if i > 0 {
			w.line("")
		}
		if err := w.entry("", 0, key, root.vals[i]); err != nil {
			return nil, err
		}
	}
	return []byte(w.b.String()), nil
}

// entry writes one "key: value" pair. prefix is the start of its first line:
// indentation, or indentation plus a list dash. indent is the column of the
// pair's sibling keys; nested content goes at indent+indentStep.
func (w *writer) entry(prefix string, indent int, key string, v *node) error {
	head := prefix + key + ":"
	switch v.kind {
	case kindNull:
		w.line(head)
	case kindScalar:
		return w.scalarEntry(head, indent, v)
	case kindMap:
		if len(v.keys) == 0 {
			w.line(head + " {}")
			return nil
		}
		w.line(head)
		return w.mapBody(v, indent+indentStep, false)
	case kindList:
		return w.listEntry(head, indent, v)
	}
	return nil
}

func (w *writer) scalarEntry(head string, indent int, v *node) error {
	if !strings.Contains(v.text, "\n") {
		s, err := scalarText(v)
		if err != nil {
			return err
		}
		w.line(head + " " + s)
		return nil
	}
	return w.block(head, indent, v.text)
}

// block writes a multi-line string as a literal block (|) when it ends in one
// newline, or a folded block (>-) when it does not. The body sits two columns
// in from the key.
func (w *writer) block(head string, indent int, text string) error {
	switch {
	case strings.HasSuffix(text, "\n\n"):
		return fmt.Errorf("block %q ends in more than one newline, which is not rendered", text)
	case strings.HasSuffix(text, "\n"):
		w.line(head + " |")
		text = strings.TrimSuffix(text, "\n")
	default:
		w.line(head + " >-")
	}
	pad := spaces(indent + indentStep)
	for _, l := range strings.Split(text, "\n") {
		if l == "" {
			w.line("")
			continue
		}
		w.line(pad + l)
	}
	return nil
}

// listEntry writes a list value. A list of scalars is flow style, as in
// "branches: [main]". A list of maps is block style, one "- " item per map.
func (w *writer) listEntry(head string, indent int, v *node) error {
	if len(v.items) == 0 {
		w.line(head + " []")
		return nil
	}
	if allScalar(v) {
		parts := make([]string, 0, len(v.items))
		for _, item := range v.items {
			s, err := scalarText(item)
			if err != nil {
				return err
			}
			parts = append(parts, s)
		}
		w.line(head + " [" + strings.Join(parts, ", ") + "]")
		return nil
	}
	w.line(head)
	return w.listBody(v, indent+indentStep)
}

// mapBody writes the entries of n with their keys at column indent. When
// dashFirst is set, the first key shares its line with a list dash two columns
// to the left, and the map's own comment is written by the list, not here.
func (w *writer) mapBody(n *node, indent int, dashFirst bool) error {
	if !dashFirst && n.comment != "" {
		w.comment(indent, n.comment)
	}
	for i, key := range n.keys {
		prefix := spaces(indent)
		column := indent
		if dashFirst && i == 0 {
			column = indent - indentStep
			prefix = spaces(column) + "- "
		}
		// Maps write their own comment inside their body; a scalar has no body.
		if v := n.vals[i]; v.kind == kindScalar && v.comment != "" {
			w.comment(column, v.comment)
		}
		if err := w.entry(prefix, indent, key, n.vals[i]); err != nil {
			return err
		}
	}
	return nil
}

// listBody writes each map item with its dash at column indent.
func (w *writer) listBody(n *node, indent int) error {
	for _, item := range n.items {
		if item.kind != kindMap {
			return fmt.Errorf("list item is not a map, which is not rendered in block style")
		}
		if item.comment != "" {
			w.comment(indent, item.comment)
		}
		if err := w.mapBody(item, indent+indentStep, true); err != nil {
			return err
		}
	}
	return nil
}

func allScalar(n *node) bool {
	for _, item := range n.items {
		if item.kind != kindScalar {
			return false
		}
	}
	return true
}

// scalarText returns the YAML text of a single-line scalar. A string that is
// empty or reads as a number is single-quoted, so it stays a string. Any other
// string must be safe as a plain scalar; otherwise the render fails.
func scalarText(v *node) (string, error) {
	if !v.isString {
		return v.text, nil
	}
	switch {
	case v.text == "" || numericLike(v.text):
		return "'" + strings.ReplaceAll(v.text, "'", "''") + "'", nil
	case !plainSafe(v.text):
		return "", fmt.Errorf("%q cannot be rendered as a plain YAML scalar", v.text)
	}
	return v.text, nil
}

// numericLike reports whether s is only digits and dots, with at least one digit.
func numericLike(s string) bool {
	digit := false
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9':
			digit = true
		case r == '.':
		default:
			return false
		}
	}
	return digit
}

// plainSafe reports whether s can be written unquoted: no leading indicator
// character, and no ": ", " #", or trailing ":" that YAML would read as syntax.
func plainSafe(s string) bool {
	if s == "" || strings.ContainsAny(s[:1], "!&*-?:,[]{}#|>'\"%@` ") {
		return false
	}
	return !strings.Contains(s, ": ") && !strings.Contains(s, " #") && !strings.HasSuffix(s, ":")
}

func spaces(n int) string {
	return strings.Repeat(" ", n)
}
