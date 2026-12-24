// SPDX-License-Identifier: MIT OR Apache-2.0

package codeshape

import "testing"

func TestFunctionMoves(t *testing.T) {
	tests := []struct {
		name   string
		change func(*moveFixture)
		want   int
	}{
		{name: "pure move", want: 1},
		{name: "raised value", change: func(f *moveFixture) { f.head.Functions[MetricGoLines]["new.go"][0].Value++ }},
		{name: "measured value rises", change: func(f *moveFixture) { f.measured.Functions[MetricGoLines]["new.go"][0].Value++ }},
		{name: "row remains", change: func(f *moveFixture) { f.head.Functions[MetricGoLines]["old.go"] = []Entry{{ID: "f", Value: 70}} }},
		{name: "function remains", change: func(f *moveFixture) { f.measured.Functions[MetricGoLines]["old.go"] = []Entry{{ID: "f", Value: 70}} }},
		{name: "different id", change: func(f *moveFixture) { f.head.Functions[MetricGoLines]["new.go"][0].ID = "g" }},
		{name: "different metric", change: func(f *moveFixture) {
			f.head.Functions[MetricGoCognitive] = f.head.Functions[MetricGoLines]
			delete(f.head.Functions, MetricGoLines)
		}},
		{name: "old file unchanged", change: func(f *moveFixture) { f.measured.Files["old.go"] = 100 }},
		{name: "old file deleted", change: func(f *moveFixture) { delete(f.measured.Files, "old.go") }, want: 1},
		{name: "base destination exists", change: func(f *moveFixture) { f.base.Functions[MetricGoLines]["new.go"] = []Entry{{ID: "f", Value: 70}} }},
		{name: "two copies", change: func(f *moveFixture) {
			f.head.Functions[MetricGoLines]["new.go"] = append(f.head.Functions[MetricGoLines]["new.go"], Entry{ID: "f", Value: 70})
			f.measured.Functions[MetricGoLines]["new.go"] = append(f.measured.Functions[MetricGoLines]["new.go"], Entry{ID: "f", Value: 70})
		}, want: 1},
		{name: "repeated id one removed", change: func(f *moveFixture) {
			f.base.Functions[MetricGoLines]["old.go"] = append(f.base.Functions[MetricGoLines]["old.go"], Entry{ID: "f", Value: 70})
			f.baseMeasured.Functions[MetricGoLines]["old.go"] = append(f.baseMeasured.Functions[MetricGoLines]["old.go"], Entry{ID: "f", Value: 70})
			f.head.Functions[MetricGoLines]["old.go"] = []Entry{{ID: "f", Value: 70}}
			f.measured.Functions[MetricGoLines]["old.go"] = []Entry{{ID: "f", Value: 70}}
		}, want: 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := newMoveFixture()
			if tt.change != nil {
				tt.change(&f)
			}
			moves := FunctionMoves(f.head, f.base, f.measured, f.baseMeasured)
			if len(moves) != tt.want {
				t.Fatalf("moves = %#v, want %d", moves, tt.want)
			}
		})
	}
}

type moveFixture struct {
	head, base             Allowlist
	measured, baseMeasured Snapshot
}

func newMoveFixture() moveFixture {
	return moveFixture{
		head:         Allowlist{Functions: FunctionMeasurements{MetricGoLines: {"new.go": {{ID: "f", Value: 70}}}}, Present: true},
		base:         Allowlist{Functions: FunctionMeasurements{MetricGoLines: {"old.go": {{ID: "f", Value: 70}}}}, Present: true},
		measured:     Snapshot{Files: map[string]int{"old.go": 10, "new.go": 80}, Functions: FunctionMeasurements{MetricGoLines: {"new.go": {{ID: "f", Value: 70}}}}},
		baseMeasured: Snapshot{Files: map[string]int{"old.go": 100}, Functions: FunctionMeasurements{MetricGoLines: {"old.go": {{ID: "f", Value: 70}}}}},
	}
}

func TestMoveRejectsSecondCopy(t *testing.T) {
	f := newMoveFixture()
	f.head.Functions[MetricGoLines]["new.go"] = append(f.head.Functions[MetricGoLines]["new.go"], Entry{ID: "f", Value: 70})
	f.measured.Functions[MetricGoLines]["new.go"] = append(f.measured.Functions[MetricGoLines]["new.go"], Entry{ID: "f", Value: 70})
	moves := FunctionMoves(f.head, f.base, f.measured, f.baseMeasured)
	findings := JudgeBaseEntries(f.head, f.base, moves...)
	if len(findings) != 1 {
		t.Fatalf("findings = %#v, want one addition", findings)
	}
}

func TestMoveMeasuredSlack(t *testing.T) {
	for _, tc := range []struct {
		name      string
		headValue int
		wantMoves int
	}{
		{name: "unchanged", headValue: 62, wantMoves: 1},
		{name: "growth within allowance", headValue: 70, wantMoves: 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newMoveFixture()
			f.baseMeasured.Functions[MetricGoLines]["old.go"][0].Value = 62
			f.measured.Functions[MetricGoLines]["new.go"][0].Value = tc.headValue
			moves := FunctionMoves(f.head, f.base, f.measured, f.baseMeasured)
			if len(moves) != tc.wantMoves {
				t.Fatalf("moves = %#v", moves)
			}
			if tc.wantMoves == 1 {
				if moves[0].Value != 62 {
					t.Fatalf("base value = %d", moves[0].Value)
				}
				if findings := JudgeBaseEntries(f.head, f.base, moves...); len(findings) != 0 {
					t.Fatalf("slack row rejected: %#v", findings)
				}
			}
		})
	}
}
