# The document converter the file service calls (ADR-0070), with the brand
# default's faces installed, so a Word, Excel or PowerPoint draft that only names
# „General Sans“ renders in it (docs/design/file-design-system.md, § Fonts).
# Built with packages/document-design/default/fonts as its context
# (ci/image_inputs.py): those files are the one copy of the faces.
FROM gotenberg/gotenberg:8.40.0-libreoffice@sha256:ce2fc1d0a43de0ecc6bbaa2d1ec7b3df06384408dd74f5826c33eedfa4dec7ab

USER root
COPY GeneralSans-Regular.ttf GeneralSans-Medium.ttf GeneralSans-Semibold.ttf GeneralSans-Italic.ttf SourceCodePro-Regular.ttf FFL.txt OFL.txt /usr/local/share/fonts/brand/
RUN chmod 0644 /usr/local/share/fonts/brand/* && fc-cache -f
USER gotenberg
