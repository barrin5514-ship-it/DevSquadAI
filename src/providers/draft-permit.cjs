const permits = new WeakSet();
exports.authorize = options => { permits.add(options); return options; };
exports.consume = options => permits.delete(options);
