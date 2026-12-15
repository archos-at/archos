# The document converter the file service calls (ADR-0070), with the brand
# default's faces installed, so a Word, Excel or PowerPoint draft that only names
# „General Sans“ renders in it (docs/design/file-design-system.md, § Fonts).
# Built with packages/document-design/default/fonts as its context
# (ci/image_inputs.py): those files are the one copy of the faces.
FROM gotenberg/gotenberg:8.37.0-libreoffice@sha256:c85f019d6ae4927714507254331cc0ed72da7b619ee798e3a45de01f54372c12

USER root
COPY GeneralSans-Regular.ttf GeneralSans-Medium.ttf GeneralSans-Semibold.ttf GeneralSans-Italic.ttf SourceCodePro-Regular.ttf FFL.txt OFL.txt /usr/local/share/fonts/brand/
RUN chmod 0644 /usr/local/share/fonts/brand/* && fc-cache -f
USER gotenberg
