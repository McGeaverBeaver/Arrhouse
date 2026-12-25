// @ts-nocheck It replaces a small part of a built-in module.
// Loaded into the app under test: notifications for the browsers' push services land in a file instead.
import { appendFileSync } from 'node:fs';
import https from 'node:https';
import { EventEmitter } from 'node:events';

const real = https.request;
https.request = (options, answer) => {
	if (options?.hostname !== 'fcm.googleapis.com') return real(options, answer);
	const request = new EventEmitter();
	const chunks = [];
	request.write = (chunk) => chunks.push(Buffer.from(chunk));
	request.destroy = () => {};
	request.end = (chunk) => {
		if (chunk) request.write(chunk);
		appendFileSync(process.env.PUSH_FILE, JSON.stringify({ path: options.path, body: Buffer.concat(chunks).toString('base64') }) + '\n');
		const response = Object.assign(new EventEmitter(), { statusCode: 201, headers: {}, setEncoding() {} });
		answer?.(response);
		request.emit('response', response);
		setImmediate(() => response.emit('end'));
	};
	return request;
};
