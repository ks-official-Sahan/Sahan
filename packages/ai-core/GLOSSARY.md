# Glossary: ai-core

**Provider**:
A company or gateway that runs AI models and is reached with its own credentials. It is Configured when its credentials are present, and can be switched on or off separately from having them.
_Avoid_: Vendor, integration, service

**Credential**:
The secret a Provider needs before it will answer, together with any address or account details that go with it. A Credential saved in the admin panel wins over one supplied by the environment; deleting the saved one brings the environment's back.
_Avoid_: Config, token, key (a key is one part of a Credential)

**Chain**:
The ordered list of Providers tried for a request, each with its own ordered models and an effort per model. All of one Provider's models are tried before the next Provider. Providers that are not available are skipped.
_Avoid_: Flow, sequence, pipeline, fallback list

**Main chain**:
The Chain every Purpose uses unless it has a better default or a custom Chain of its own.
_Avoid_: Global chain, primary chain

**Default chain**:
The Chain used while nobody has chosen one. It holds only the Configured Providers, in the built-in order, so it changes as Providers are configured.
_Avoid_: Fallback chain

**Purpose**:
What an AI request is for, such as writing a blog post or answering a visitor. Each Purpose may follow the Main chain or have its own.
_Avoid_: Feature, use case, task

**Effort**:
How much thinking a model is asked to do before it answers, chosen per model in a Chain. Not every model accepts it.
_Avoid_: Reasoning level, quality, thinking budget

**Paid use**:
Permission for a Provider to run requests that cost money. Only a developer grants it, one Provider at a time.
_Avoid_: Premium, billing

**Usage limit**:
The most a Provider, or one of its models, may be used in a period, counted in requests, tokens or estimated cost. Once it is reached, Chains skip that Provider or model until the period ends. A few Providers start with a daily one just under their free allowance; a saved limit replaces it.
_Avoid_: Monthly limit, budget, quota, rate limit

**Strict limit**:
A limit on a Provider's requests, tokens or Neurons per minute, day, month or in total, that a request can never pass. The largest possible use of a request is reserved before it is sent, and a request that cannot be reserved is not sent.
_Avoid_: Hard limit, cap

**Neuron**:
Cloudflare Workers AI's own unit of use. Each model turns its input and output tokens into Neurons at a fixed rate, and the free allowance is counted in them.
_Avoid_: Credit, token

**Provider incident**:
A period during which a Provider keeps failing, from its third failure in a row until its next success.
_Avoid_: Outage, downtime, Incident (on its own, that belongs to a Monitor)

**Snapshot**:
A saved copy of the whole AI configuration at one moment, which can be compared with and restored. It never holds Credentials.
_Avoid_: Backup, version, revision
