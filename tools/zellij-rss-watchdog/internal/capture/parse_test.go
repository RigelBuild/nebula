package capture

import (
	"reflect"
	"testing"
)

func TestSSParsingJoinsClientPeerInodesToServerLocalInodes(t *testing.T) {
	server := `u_str ESTAB 0 0 /run/user/1000/zellij/example-session 183845950 * 183833990 users:(("zellij daemon",pid=123,fd=29))`
	client := `u_str ESTAB 0 0 * 183833990 * 183845950 users:(("zellij helper",pid=456,fd=5))`
	unrelated := `u_str ESTAB 0 0 * 183900001 * 183900002 users:(("bash",pid=789,fd=3))`
	serverLines, peers := parseSsPeers(server+"\n"+client+"\n"+unrelated, "123")
	if !reflect.DeepEqual(serverLines, []string{server}) {
		t.Fatalf("serverLines = %v", serverLines)
	}
	if !reflect.DeepEqual(peers, []string{"456"}) {
		t.Fatalf("peerPIDs = %v, want [456]", peers)
	}
}

func TestSSParserIgnoresMalformedFieldRows(t *testing.T) {
	malformed := `u_str ESTAB 0 0 * 123 users:(("zellij",pid=123,fd=4))`
	serverLines, peers := parseSsPeers(malformed, "123")
	if !reflect.DeepEqual(serverLines, []string{malformed}) || len(peers) != 0 {
		t.Fatalf("got serverLines=%v peerPIDs=%v", serverLines, peers)
	}
	serverLines, peers = parseSsPeers("", "123")
	if len(serverLines) != 0 || len(peers) != 0 {
		t.Fatalf("empty input gave serverLines=%v peerPIDs=%v", serverLines, peers)
	}
}
