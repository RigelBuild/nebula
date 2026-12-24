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
		usedHead := map[string]map[int]bool{}
		usedBase := map[string]map[int]bool{}
		for _, path := range SortedEntryPaths(head.Functions[metric]) {
			for index, entry := range head.Functions[metric][path] {
				if countID(base.Functions[metric][path], entry.ID) > 0 {
					continue
				}
				oldPath, oldIndex, headIndex, baseIndex, ok := moveSource(
					metric, path, entry, head, base, measured, baseMeasured, used, usedHead, usedBase,
				)
				if ok {
					markUsed(used, oldPath, oldIndex)
					markUsed(usedHead, path, headIndex)
					markUsed(usedBase, oldPath, baseIndex)
					value := baseMeasured.Functions[metric][oldPath][baseIndex].Value
					moves = append(moves, Move{Metric: metric, Path: path, ID: entry.ID, Index: index, BasePath: oldPath, Value: value})
				}
			}
		}
	}
	return moves
}

func moveSource(metric Metric, path string, entry Entry, head, base Allowlist, measured, baseMeasured Snapshot,
	used, usedHead, usedBase map[string]map[int]bool,
) (string, int, int, int, bool) {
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
			if usedCount(oldRows, entry.ID, used[oldPath]) >= available {
				continue
			}
			headIndex, baseIndex, ok := measuredPair(
				measured.Functions[metric][path], baseMeasured.Functions[metric][oldPath],
				entry, usedHead[path], usedBase[oldPath],
			)
			if ok {
				return oldPath, index, headIndex, baseIndex, true
			}
		}
	}
	return "", 0, 0, 0, false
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

func measuredPair(head, base []Entry, entry Entry, usedHead, usedBase map[int]bool) (int, int, bool) {
	for headIndex, current := range head {
		if current.ID != entry.ID || current.Value > entry.Value || usedHead[headIndex] {
			continue
		}
		for baseIndex, previous := range base {
			if previous.ID == entry.ID && current.Value <= previous.Value && !usedBase[baseIndex] {
				return headIndex, baseIndex, true
			}
		}
	}
	return 0, 0, false
}

func markUsed(used map[string]map[int]bool, path string, index int) {
	if used[path] == nil {
		used[path] = map[int]bool{}
	}
	used[path][index] = true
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
