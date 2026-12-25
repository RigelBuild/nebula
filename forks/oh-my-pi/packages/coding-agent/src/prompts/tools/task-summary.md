<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
<task-result id="{{id}}" agent="{{agentName}}" status="{{status}}" duration="{{duration}}"{{#if model}} model="{{model}}"{{/if}}>
{{#if truncated}}{{#if meta}}<meta lines="{{meta.lineCount}}" size="{{meta.charSize}}" />{{/if}}{{/if}}
{{#if abortReason}}
<abort-reason>{{abortReason}}{{#if resumable}} — the agent is still live with its full context; message it via `write agent://{{id}}` to resume instead of redoing the work.{{/if}}</abort-reason>
{{/if}}
{{#if error}}
=======
<task-result id="{{id}}" agent="{{agentName}}" status="{{status}}"{% if model %} model="{{model}}"{% endif %}{% if fallback %} fallback="true"{% endif %} duration="{{duration}}">
{% if truncated %}{% if meta %}<meta lines="{{meta.lineCount}}" size="{{meta.charSize}}" />{% endif %}{% endif %}
{% if abortReason %}
<abort-reason>{{abortReason}}{% if resumable %} — the agent is still live with its full context; message it via `write agent://{{id}}` to resume instead of redoing the work.{% endif %}</abort-reason>
{% endif %}
{% if error %}
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
<error>{{error}}</error>
{% endif %}
{% if truncated %}
<preview full-output="agent://{{id}}">
{{preview}}
</preview>
{% else %}
<output>
{{preview}}
</output>
{% endif %}
{% if handedOffJobs %}
<handed-off-jobs>
These jobs are now yours. Need a result? Use `wait`. To cancel, write empty `content` to `proc://<id>/kill`.
{% for job in handedOffJobs %}
- `{{job.id}}`: {{job.label}}; {% if job.observeOnly %}observe-only; {% endif %}{% if job.deadline %}deadline {{job.deadline}}{% else %}no deadline{% endif %}
{% endfor %}
</handed-off-jobs>
{% endif %}
{% if mergeSummary %}
<merge-summary>
{{mergeSummary}}
</merge-summary>
{% endif %}
</task-result>
