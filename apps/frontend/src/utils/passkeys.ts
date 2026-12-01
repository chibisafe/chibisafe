import * as v from 'valibot';

const verification = v.picklist(['required', 'preferred', 'discouraged']);
const descriptor = v.object({
	id: v.string(),
	type: v.literal('public-key'),
	transports: v.optional(v.array(v.picklist(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'])))
});

// The OpenAPI contract exposes options as unknown. Validate the WebAuthn fields
// before handing them to the browser instead of asserting an unchecked type.
export const authenticationOptionsSchema = v.object({
	challenge: v.string(),
	rpId: v.optional(v.string()),
	timeout: v.optional(v.number()),
	userVerification: v.optional(verification),
	allowCredentials: v.optional(v.array(descriptor))
});

export const registrationOptionsSchema = v.object({
	challenge: v.string(),
	rp: v.object({ id: v.optional(v.string()), name: v.string() }),
	user: v.object({ id: v.string(), name: v.string(), displayName: v.string() }),
	pubKeyCredParams: v.array(v.object({ type: v.literal('public-key'), alg: v.number() })),
	timeout: v.optional(v.number()),
	attestation: v.optional(v.picklist(['none', 'direct', 'indirect', 'enterprise'])),
	excludeCredentials: v.optional(v.array(descriptor)),
	authenticatorSelection: v.optional(
		v.object({
			authenticatorAttachment: v.optional(v.picklist(['platform', 'cross-platform'])),
			residentKey: v.optional(verification),
			requireResidentKey: v.optional(v.boolean()),
			userVerification: v.optional(verification)
		})
	),
	extensions: v.optional(v.object({ credProps: v.optional(v.boolean()) }))
});
