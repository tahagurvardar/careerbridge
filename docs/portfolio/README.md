# CareerBridge portfolio pack

Start here to review the project quickly. Every claim links to evidence; anything unverified says so.

| Document                                                       | What it is                                                                                                       |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [Case study](case-study.md)                                    | Problem, architecture, decisions, what testing found, limitations                                                |
| [Diagrams](diagrams.md)                                        | System architecture, database relationships (generated from the schema), Candidate / Recruiter / Admin workflows |
| [Feature inventory](feature-inventory.md)                      | Each feature mapped to the browser, integration and unit tests that exercise it                                  |
| [Test and security evidence](evidence.md)                      | What each test layer proves and its limits                                                                       |
| [Screenshots](screenshots/README.md)                           | 21 real screenshots of the running application with synthetic data                                               |
| [Local installation and review guide](../local-development.md) | How to run it yourself                                                                                           |
| [Deployment, release notes and rollback](../deployment.md)     | Including the hardening release                                                                                  |
| [Engineering progress](../audits/engineering-progress.md)      | Phase log, checkpoints and gates                                                                                 |
| [Phase reports](../audits/)                                    | Security, E2E, performance and release reports with exact commands and exit codes                                |

**Status in one paragraph:** a three-role hiring platform with a 558-test unit suite, a 245-test PostgreSQL integration suite and a 45-test Chrome suite, all green locally, plus an automated accessibility scan and an isolated load test. It has not been deployed since the hardening work, remote CI has not run it, legal pages are still absent, and real email delivery, real object storage and production proxy behaviour remain unverified launch gates.
