// SPDX-License-Identifier: MIT OR Apache-2.0

package codeshape

// Move identifies one head allowlist row justified by a removed base row.
type Move struct {
	Metric   Metric
	Path     string
	ID       string
	Index    int
	BasePath string
	Value    int
}

// FunctionMoves pairs removed rows with measured head rows without reusing a base row.
func FunctionMoves(head, base Allowlist, measured, baseMeasured Snapshot) []Move {
	moves := []Move{}
	for _, metric := range FunctionMetrics() {
		used := map[string]map[int]bool{}
		for _, path := range SortedEntryPaths(head.Functions[metric]) {
			for index, entry := range head.Functions[metric][path] {
				if countID(base.Functions[metric][path], entry.ID) > 0 {
					continue
				}
				if countAtMost(measured.Functions[metric][path], entry.ID, entry.Value) <= countMoves(moves, metric, path, entry.ID, head) {
					continue
				}
				oldPath, oldIndex, ok := moveSource(metric, path, entry, head, base, measured, baseMeasured, used)
				if ok {
					if used[oldPath] == nil {
						used[oldPath] = map[int]bool{}
					}
					used[oldPath][oldIndex] = true
					moves = append(moves, Move{Metric: metric, Path: path, ID: entry.ID, Index: index, BasePath: oldPath, Value: entry.Value})
				}
			}
		}
	}
	return moves
}

func moveSource(metric Metric, path string, entry Entry, head, base Allowlist, measured, baseMeasured Snapshot, used map[string]map[int]bool) (string, int, bool) {
	for _, oldPath := range SortedEntryPaths(base.Functions[metric]) {
		oldLines, oldExists := baseMeasured.Files[oldPath]
		newLines, newExists := measured.Files[oldPath]
		if oldPath == path || !oldExists || (newExists && newLines >= oldLines) {
			continue
		}
		oldRows := base.Functions[metric][oldPath]
		removedRows := countID(oldRows, entry.ID) - countID(head.Functions[metric][oldPath], entry.ID)
		removedMeasured := countID(baseMeasured.Functions[metric][oldPath], entry.ID) - countID(measured.Functions[metric][oldPath], entry.ID)
		available := min(removedRows, removedMeasured)
		for index, previous := range oldRows {
			if previous.ID != entry.ID || previous.Value != entry.Value || used[oldPath][index] {
				continue
			}
			if usedCount(oldRows, entry.ID, used[oldPath]) < available {
				return oldPath, index, true
			}
		}
	}
	return "", 0, false
}

func countID(entries []Entry, id string) int {
	count := 0
	for _, entry := range entries {
		if entry.ID == id {
			count++
		}
	}
	return count
}

func countAtMost(entries []Entry, id string, value int) int {
	count := 0
	for _, entry := range entries {
		if entry.ID == id && entry.Value <= value {
			count++
		}
	}
	return count
}

func usedCount(entries []Entry, id string, used map[int]bool) int {
	count := 0
	for index, entry := range entries {
		if entry.ID == id && used[index] {
			count++
		}
	}
	return count
}

func countMoves(moves []Move, metric Metric, path, id string, head Allowlist) int {
	count := 0
	for _, move := range moves {
		if move.Metric == metric && move.Path == path && head.Functions[metric][path][move.Index].ID == id {
			count++
		}
	}
	return count
}
