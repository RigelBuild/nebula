package main

import "testing"

func TestWithBaseFieldsEditsOnlyDeclaredMembers(t *testing.T) {
	tests := []struct {
		name, base, tip, want string
	}{
		{name: "replace", base: "{\n  \"x\": 1,\n  \"b\": 2\n}\n", tip: "{\n  \"x\": {\"y\": 9},\n  \"b\": 3\n}\n", want: "{\n  \"x\": 1,\n  \"b\": 3\n}\n"},
		{name: "remove first", base: "{\n  \"b\": 2\n}\n", tip: "{\n  \"x\": 1,\n  \"b\": 3\n}\n", want: "{\n  \"b\": 3\n}\n"},
		{name: "remove last", base: "{\n  \"b\": 2\n}\n", tip: "{\n  \"b\": 3,\n  \"x\": 1\n}\n", want: "{\n  \"b\": 3\n}\n"},
		{name: "restore first", base: "{\n  \"x\": 1,\n  \"b\": 2\n}\n", tip: "{\n  \"b\": 3\n}\n", want: "{\n  \"x\": 1,\n  \"b\": 3\n}\n"},
		{name: "restore middle", base: "{\n  \"a\": 0,\n  \"x\": 1,\n  \"b\": 2\n}\n", tip: "{\n  \"a\": 0,\n  \"b\": 3\n}\n", want: "{\n  \"a\": 0,\n  \"x\": 1,\n  \"b\": 3\n}\n"},
		{name: "absent from both", base: "{\"b\":2}", tip: "{\"b\":3}", want: "{\"b\":3}"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := string(withBaseFields([]byte(test.base), []byte(test.tip), []string{"x"})); got != test.want {
				t.Errorf("withBaseFields = %q, want %q", got, test.want)
			}
		})
	}
}
