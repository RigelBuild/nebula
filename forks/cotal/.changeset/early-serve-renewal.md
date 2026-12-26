---
"@cotal-ai/manager": patch
---

The manager no longer skips its scheduled `endpoint-serve` credential renewal when the timer fires 1 to 2 ms early. A timer that fires while the credential still reads healthy is set again from the current credential, and no renewal timer is set once the manager is stopping.
