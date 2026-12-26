// Copyright 2022 Woodpecker Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

package types

import (
	"database/sql"
	"errors"
)

var (
	// RecordNotExist a Get or Update could not find the requested record.
	ErrRecordNotExist = sql.ErrNoRows

	// ErrInsertDuplicateDetected is returned when an insert fails because of unique constrains.
	ErrInsertDuplicateDetected = errors.New("on insert duplicate based on constraints was detected")

<<<<<<< 8772bccf7766c22c8fb630948fefe8b7506b68c8
	// ErrUpdateConflict a conditional update found the row changed since it was read.
	ErrUpdateConflict = errors.New("record changed since it was read")
=======
	// ErrDatabaseLocked is returned when an operation failed because the database is locked (usually a transitory state).
	ErrDatabaseLocked = errors.New("database is locked")
>>>>>>> 67ea88cdfdb1ddb651e8be51788f9890e5f5fc5d
)
