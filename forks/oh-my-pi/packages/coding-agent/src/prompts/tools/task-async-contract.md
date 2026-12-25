<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
{{#if subagent}}Results arrive only while this run is live; NEVER poll.{{#if waitTool}} Your run ends when you yield: call `wait` on pending jobs before you end your turn.{{/if}}{{else}}Results auto-deliver; NEVER poll.{{#if waitTool}} Completely blocked? Call `wait` until it returns the first settled job you started.{{/if}}{{/if}}
=======
Results auto-deliver; NEVER poll.{% if waitTool %} Completely blocked? Call `wait` until it returns the first settled job you started.{% endif %}
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
`completed`: subagent yielded successfully; claimed artifacts unverified.
