// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"fmt"
	"os"
	"strconv"

	"cuelang.org/go/cue"
	"cuelang.org/go/cue/cuecontext"
)

// renderFile compiles the CUE source and renders the workflow it defines.
func renderFile(path string) ([]byte, error) {
	src, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	root := cuecontext.New().CompileBytes(src, cue.Filename(path))
	if err := root.Err(); err != nil {
		return nil, fmt.Errorf("compile %s: %w", path, err)
	}
	wf := root.LookupPath(cue.ParsePath("workflow"))
	if err := wf.Validate(cue.Concrete(true)); err != nil {
		return nil, fmt.Errorf("workflow in %s is not concrete: %w", path, err)
	}
	n, err := toNode(wf)
	if err != nil {
		return nil, err
	}
	return renderDocument(n)
}

// toNode converts a concrete CUE value into a node tree. Map keys keep the
// order of the CUE source, so the render follows the source's order.
func toNode(v cue.Value) (*node, error) {
	n := &node{comment: commentOf(v)}
	switch v.Kind() {
	case cue.NullKind:
		n.kind = kindNull
	case cue.BoolKind:
		b, err := v.Bool()
		if err != nil {
			return nil, err
		}
		n.text = strconv.FormatBool(b)
	case cue.IntKind:
		i, err := v.Int64()
		if err != nil {
			return nil, err
		}
		n.text = strconv.FormatInt(i, 10)
	case cue.StringKind:
		s, err := v.String()
		if err != nil {
			return nil, err
		}
		n.text = s
		n.isString = true
	case cue.StructKind:
		return n, toMap(v, n)
	case cue.ListKind:
		return n, toList(v, n)
	default:
		return nil, fmt.Errorf("unsupported CUE kind %v", v.Kind())
	}
	return n, nil
}

func toMap(v cue.Value, n *node) error {
	n.kind = kindMap
	iter, err := v.Fields()
	if err != nil {
		return err
	}
	for iter.Next() {
		key := iter.Selector().Unquoted()
		child, err := toNode(iter.Value())
		if err != nil {
			return fmt.Errorf("%s: %w", key, err)
		}
		n.keys = append(n.keys, key)
		n.vals = append(n.vals, child)
	}
	return nil
}

func toList(v cue.Value, n *node) error {
	n.kind = kindList
	iter, err := v.List()
	if err != nil {
		return err
	}
	for iter.Next() {
		child, err := toNode(iter.Value())
		if err != nil {
			return err
		}
		n.items = append(n.items, child)
	}
	return nil
}

// commentOf returns the text of a #comment field, or "" when the value has none.
func commentOf(v cue.Value) string {
	s, err := v.LookupPath(cue.ParsePath("#comment")).String()
	if err != nil {
		return ""
	}
	return s
}
