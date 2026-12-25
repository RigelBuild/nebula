module go.woodpecker-ci.org/autoscaler

go 1.27.0

<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
toolchain go1.27.4

require (
	github.com/aws/aws-sdk-go-v2 v1.48.2
	github.com/aws/aws-sdk-go-v2/config v1.33.23
	github.com/aws/aws-sdk-go-v2/credentials v1.21.5
	github.com/aws/aws-sdk-go-v2/service/ec2 v1.351.0
	github.com/aws/aws-sdk-go-v2/service/sts v1.53.2
	github.com/aws/smithy-go v1.28.11
	github.com/digitalocean/godo v1.247.0
	github.com/docker/go-units v0.5.0
	github.com/gophercloud/gophercloud/v2 v2.16.0
	github.com/hetznercloud/hcloud-go/v2 v2.53.0
	github.com/joho/godotenv v1.5.1
	github.com/linode/linodego/v2 v2.11.0
	github.com/oracle/oci-go-sdk/v65 v65.132.0
	github.com/rs/zerolog v1.35.1
	github.com/scaleway/scaleway-sdk-go v1.41.0
	github.com/stretchr/testify v1.12.1
	github.com/urfave/cli/v3 v3.14.0
<<<<<<< ours
<<<<<<< ours
	github.com/vultr/govultr/v3 v3.33.2
	go.woodpecker-ci.org/woodpecker/v3 v3.19.0
	golang.org/x/crypto v0.58.0
	golang.org/x/net v0.62.0
	golang.org/x/oauth2 v0.37.0
	k8s.io/api v0.37.1
	k8s.io/apimachinery v0.37.1
	k8s.io/client-go v0.37.1
	k8s.io/utils v0.0.0-20260626114624-be93311217bd
	sigs.k8s.io/yaml v1.6.0
=======
=======
>>>>>>> theirs
	github.com/vultr/govultr/v3 v3.34.0
	go.woodpecker-ci.org/woodpecker/v3 v3.21.0
	golang.org/x/crypto v0.59.0
	golang.org/x/net v0.63.0
	golang.org/x/oauth2 v0.38.0
<<<<<<< ours
>>>>>>> theirs
=======
>>>>>>> theirs
)

require (
	github.com/aws/aws-sdk-go-v2/feature/ec2/imds v1.20.11 // indirect
	github.com/aws/aws-sdk-go-v2/internal/configsources v1.5.14 // indirect
	github.com/aws/aws-sdk-go-v2/internal/endpoints/v2 v2.8.14 // indirect
	github.com/aws/aws-sdk-go-v2/internal/v4a v1.5.14 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/accept-encoding v1.13.27 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/presigned-url v1.14.14 // indirect
	github.com/aws/aws-sdk-go-v2/service/signin v1.14.2 // indirect
	github.com/aws/aws-sdk-go-v2/service/sso v1.39.7 // indirect
	github.com/aws/aws-sdk-go-v2/service/ssooidc v1.44.7 // indirect
=======
toolchain go1.27.5

require (
	github.com/aws/aws-sdk-go-v2 v1.49.1
	github.com/aws/aws-sdk-go-v2/config v1.33.30
	github.com/aws/aws-sdk-go-v2/credentials v1.21.11
	github.com/aws/aws-sdk-go-v2/service/ec2 v1.354.0
	github.com/aws/aws-sdk-go-v2/service/sts v1.56.1
	github.com/aws/smithy-go v1.30.0
	github.com/digitalocean/godo v1.254.0
	github.com/docker/go-units v0.5.0
	github.com/gophercloud/gophercloud/v2 v2.16.0
	github.com/hetznercloud/hcloud-go/v2 v2.54.0
	github.com/joho/godotenv v1.5.1
	github.com/linode/linodego/v3 v3.0.1
	github.com/oracle/oci-go-sdk/v65 v65.133.0
	github.com/rs/zerolog v1.35.1
	github.com/scaleway/scaleway-sdk-go v1.42.0
	github.com/stretchr/testify v1.12.1
	github.com/urfave/cli/v3 v3.15.0
	github.com/vultr/govultr/v3 v3.35.0
	go.woodpecker-ci.org/woodpecker/v3 v3.21.0
	golang.org/x/crypto v0.61.0
	golang.org/x/net v0.65.0
	golang.org/x/oauth2 v0.38.0
)

require (
	github.com/aws/aws-sdk-go-v2/feature/ec2/imds v1.20.13 // indirect
	github.com/aws/aws-sdk-go-v2/internal/configsources v1.5.16 // indirect
	github.com/aws/aws-sdk-go-v2/internal/endpoints/v2 v2.8.16 // indirect
	github.com/aws/aws-sdk-go-v2/internal/v4a v1.5.16 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/accept-encoding v1.13.28 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/presigned-url v1.14.16 // indirect
	github.com/aws/aws-sdk-go-v2/service/signin v1.15.0 // indirect
	github.com/aws/aws-sdk-go-v2/service/sso v1.40.0 // indirect
	github.com/aws/aws-sdk-go-v2/service/ssooidc v1.45.0 // indirect
>>>>>>> theirs
=======
toolchain go1.27.5

require (
	github.com/aws/aws-sdk-go-v2 v1.50.0
	github.com/aws/aws-sdk-go-v2/config v1.34.0
	github.com/aws/aws-sdk-go-v2/credentials v1.22.0
	github.com/aws/aws-sdk-go-v2/service/ec2 v1.355.0
	github.com/aws/aws-sdk-go-v2/service/sts v1.57.0
	github.com/aws/smithy-go v1.31.0
	github.com/digitalocean/godo v1.256.0
	github.com/docker/go-units v0.5.0
	github.com/gophercloud/gophercloud/v2 v2.16.0
	github.com/hetznercloud/hcloud-go/v2 v2.54.0
	github.com/joho/godotenv v1.5.1
	github.com/linode/linodego/v3 v3.1.0
	github.com/oracle/oci-go-sdk/v65 v65.133.0
	github.com/rs/zerolog v1.35.1
	github.com/scaleway/scaleway-sdk-go v1.43.0
	github.com/stretchr/testify v1.12.1
	github.com/urfave/cli/v3 v3.15.2
	github.com/vultr/govultr/v3 v3.35.0
	go.woodpecker-ci.org/woodpecker/v3 v3.21.0
	golang.org/x/crypto v0.61.0
	golang.org/x/net v0.65.0
	golang.org/x/oauth2 v0.38.0
)

require (
	github.com/aws/aws-sdk-go-v2/feature/ec2/imds v1.20.14 // indirect
	github.com/aws/aws-sdk-go-v2/internal/configsources v1.5.17 // indirect
	github.com/aws/aws-sdk-go-v2/internal/endpoints/v2 v2.8.17 // indirect
	github.com/aws/aws-sdk-go-v2/internal/v4a v1.5.17 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/accept-encoding v1.13.29 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/presigned-url v1.14.17 // indirect
	github.com/aws/aws-sdk-go-v2/service/signin v1.16.0 // indirect
	github.com/aws/aws-sdk-go-v2/service/sso v1.41.0 // indirect
	github.com/aws/aws-sdk-go-v2/service/ssooidc v1.46.0 // indirect
>>>>>>> theirs
=======
toolchain go1.27.5

require (
	github.com/aws/aws-sdk-go-v2 v1.51.0
	github.com/aws/aws-sdk-go-v2/config v1.34.1
	github.com/aws/aws-sdk-go-v2/credentials v1.22.1
	github.com/aws/aws-sdk-go-v2/service/ec2 v1.355.1
	github.com/aws/aws-sdk-go-v2/service/sts v1.57.1
	github.com/aws/smithy-go v1.31.0
	github.com/digitalocean/godo v1.256.0
	github.com/docker/go-units v0.5.0
	github.com/gophercloud/gophercloud/v2 v2.16.0
	github.com/hetznercloud/hcloud-go/v2 v2.54.0
	github.com/joho/godotenv v1.5.1
	github.com/linode/linodego/v3 v3.1.0
	github.com/oracle/oci-go-sdk/v65 v65.134.0
	github.com/rs/zerolog v1.35.1
	github.com/scaleway/scaleway-sdk-go v1.43.0
	github.com/stretchr/testify v1.12.1
	github.com/urfave/cli/v3 v3.15.2
	github.com/vultr/govultr/v3 v3.35.0
	go.woodpecker-ci.org/woodpecker/v3 v3.21.0
	golang.org/x/crypto v0.62.0
	golang.org/x/net v0.65.0
	golang.org/x/oauth2 v0.38.0
)

require (
=======
toolchain go1.27.5

require (
	github.com/aws/aws-sdk-go-v2 v1.51.0
	github.com/aws/aws-sdk-go-v2/config v1.34.1
	github.com/aws/aws-sdk-go-v2/credentials v1.22.1
	github.com/aws/aws-sdk-go-v2/service/ec2 v1.356.0
	github.com/aws/aws-sdk-go-v2/service/sts v1.57.1
	github.com/aws/smithy-go v1.31.1
	github.com/digitalocean/godo v1.256.0
	github.com/docker/go-units v0.5.0
	github.com/gophercloud/gophercloud/v2 v2.16.0
	github.com/hetznercloud/hcloud-go/v2 v2.54.0
	github.com/joho/godotenv v1.5.1
	github.com/linode/linodego/v3 v3.1.0
	github.com/oracle/oci-go-sdk/v65 v65.134.0
	github.com/rs/zerolog v1.35.1
	github.com/scaleway/scaleway-sdk-go v1.43.0
	github.com/stretchr/testify v1.12.1
	github.com/urfave/cli/v3 v3.15.2
	github.com/vultr/govultr/v3 v3.35.1
	go.woodpecker-ci.org/woodpecker/v3 v3.21.0
	golang.org/x/crypto v0.62.0
	golang.org/x/net v0.65.0
	golang.org/x/oauth2 v0.38.0
)

require (
>>>>>>> theirs
	github.com/aws/aws-sdk-go-v2/feature/ec2/imds v1.20.15 // indirect
	github.com/aws/aws-sdk-go-v2/internal/configsources v1.5.18 // indirect
	github.com/aws/aws-sdk-go-v2/internal/endpoints/v2 v2.8.18 // indirect
	github.com/aws/aws-sdk-go-v2/internal/v4a v1.5.18 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/accept-encoding v1.13.30 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/presigned-url v1.14.18 // indirect
	github.com/aws/aws-sdk-go-v2/service/signin v1.16.1 // indirect
	github.com/aws/aws-sdk-go-v2/service/sso v1.41.1 // indirect
	github.com/aws/aws-sdk-go-v2/service/ssooidc v1.46.1 // indirect
<<<<<<< ours
>>>>>>> theirs
=======
>>>>>>> theirs
=======
toolchain go1.27.5

require (
	github.com/aws/aws-sdk-go-v2 v1.51.1
	github.com/aws/aws-sdk-go-v2/config v1.34.2
	github.com/aws/aws-sdk-go-v2/credentials v1.22.2
	github.com/aws/aws-sdk-go-v2/service/ec2 v1.356.1
	github.com/aws/aws-sdk-go-v2/service/sts v1.57.2
	github.com/aws/smithy-go v1.31.2
	github.com/digitalocean/godo v1.260.0
	github.com/docker/go-units v0.5.0
	github.com/gophercloud/gophercloud/v2 v2.16.0
	github.com/hetznercloud/hcloud-go/v2 v2.54.0
	github.com/joho/godotenv v1.5.1
	github.com/linode/linodego/v3 v3.1.0
	github.com/oracle/oci-go-sdk/v65 v65.134.0
	github.com/rs/zerolog v1.35.1
	github.com/scaleway/scaleway-sdk-go v1.44.0
	github.com/stretchr/testify v1.12.1
	github.com/urfave/cli/v3 v3.16.0
	github.com/vultr/govultr/v3 v3.35.1
	go.woodpecker-ci.org/woodpecker/v3 v3.21.0
	golang.org/x/crypto v0.62.0
	golang.org/x/net v0.65.0
	golang.org/x/oauth2 v0.38.0
)

require (
	github.com/aws/aws-sdk-go-v2/feature/ec2/imds v1.20.16 // indirect
	github.com/aws/aws-sdk-go-v2/internal/configsources v1.5.19 // indirect
	github.com/aws/aws-sdk-go-v2/internal/endpoints/v2 v2.8.19 // indirect
	github.com/aws/aws-sdk-go-v2/internal/v4a v1.5.19 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/accept-encoding v1.13.31 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/presigned-url v1.14.19 // indirect
	github.com/aws/aws-sdk-go-v2/service/signin v1.16.2 // indirect
	github.com/aws/aws-sdk-go-v2/service/sso v1.41.2 // indirect
	github.com/aws/aws-sdk-go-v2/service/ssooidc v1.46.2 // indirect
>>>>>>> theirs
=======
toolchain go1.27.5

require (
	github.com/aws/aws-sdk-go-v2 v1.51.2
	github.com/aws/aws-sdk-go-v2/config v1.34.3
	github.com/aws/aws-sdk-go-v2/credentials v1.22.3
	github.com/aws/aws-sdk-go-v2/service/ec2 v1.358.0
	github.com/aws/aws-sdk-go-v2/service/sts v1.57.3
	github.com/aws/smithy-go v1.32.1
	github.com/digitalocean/godo v1.260.0
	github.com/docker/go-units v0.5.0
	github.com/gophercloud/gophercloud/v2 v2.16.0
	github.com/hetznercloud/hcloud-go/v2 v2.54.0
	github.com/joho/godotenv v1.5.1
	github.com/linode/linodego/v3 v3.1.0
	github.com/oracle/oci-go-sdk/v65 v65.134.1
	github.com/rs/zerolog v1.35.1
	github.com/scaleway/scaleway-sdk-go v1.44.0
	github.com/stretchr/testify v1.12.1
	github.com/urfave/cli/v3 v3.16.3
	github.com/vultr/govultr/v3 v3.35.1
	go.woodpecker-ci.org/woodpecker/v3 v3.21.0
	golang.org/x/crypto v0.62.0
	golang.org/x/net v0.65.0
	golang.org/x/oauth2 v0.38.0
)

require (
	github.com/aws/aws-sdk-go-v2/feature/ec2/imds v1.20.17 // indirect
	github.com/aws/aws-sdk-go-v2/internal/configsources v1.5.20 // indirect
	github.com/aws/aws-sdk-go-v2/internal/endpoints/v2 v2.8.20 // indirect
	github.com/aws/aws-sdk-go-v2/internal/v4a v1.5.20 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/accept-encoding v1.13.32 // indirect
	github.com/aws/aws-sdk-go-v2/service/internal/presigned-url v1.14.20 // indirect
	github.com/aws/aws-sdk-go-v2/service/signin v1.16.3 // indirect
	github.com/aws/aws-sdk-go-v2/service/sso v1.41.3 // indirect
	github.com/aws/aws-sdk-go-v2/service/ssooidc v1.46.3 // indirect
>>>>>>> theirs
	github.com/beorn7/perks v1.0.1 // indirect
	github.com/cespare/xxhash/v2 v2.3.0 // indirect
	github.com/davecgh/go-spew v1.1.2-0.20180830191138-d8f796af33cc // indirect
	github.com/emicklei/go-restful/v3 v3.13.0 // indirect
	github.com/fxamacker/cbor/v2 v2.9.1 // indirect
	github.com/go-logr/logr v1.4.3 // indirect
	github.com/go-openapi/jsonpointer v1.0.0 // indirect
	github.com/go-openapi/jsonreference v1.0.0 // indirect
	github.com/go-openapi/swag v0.27.1 // indirect
	github.com/go-openapi/swag/cmdutils v0.27.1 // indirect
	github.com/go-openapi/swag/conv v0.27.1 // indirect
	github.com/go-openapi/swag/fileutils v0.27.1 // indirect
	github.com/go-openapi/swag/jsonutils v0.27.1 // indirect
	github.com/go-openapi/swag/loading v0.27.1 // indirect
	github.com/go-openapi/swag/mangling v0.27.1 // indirect
	github.com/go-openapi/swag/netutils v0.27.1 // indirect
	github.com/go-openapi/swag/pools v0.27.1 // indirect
	github.com/go-openapi/swag/stringutils v0.27.1 // indirect
	github.com/go-openapi/swag/typeutils v0.27.1 // indirect
	github.com/go-openapi/swag/yamlutils v0.27.1 // indirect
	github.com/gofrs/flock v0.10.0 // indirect
	github.com/google/gnostic-models v0.7.0 // indirect
	github.com/google/go-querystring v1.2.0 // indirect
	github.com/google/uuid v1.6.0 // indirect
	github.com/hashicorp/go-cleanhttp v0.5.2 // indirect
	github.com/hashicorp/go-retryablehttp v0.7.8 // indirect
	github.com/json-iterator/go v1.1.12 // indirect
	github.com/mattn/go-colorable v0.1.14 // indirect
	github.com/mattn/go-isatty v0.0.20 // indirect
	github.com/modern-go/concurrent v0.0.0-20180306012644-bacd9c7ef1dd // indirect
	github.com/modern-go/reflect2 v1.0.3-0.20250322232337-35a7c28c31ee // indirect
	github.com/munnerz/goautoneg v0.0.0-20191010083416-a7dc8b61c822 // indirect
	github.com/prometheus/client_golang v1.25.0 // indirect
	github.com/prometheus/client_model v0.6.3 // indirect
	github.com/prometheus/common v0.72.0 // indirect
	github.com/prometheus/procfs v0.22.0 // indirect
	github.com/sony/gobreaker/v2 v2.4.0 // indirect
	github.com/spf13/pflag v1.0.10 // indirect
	github.com/stretchr/objx v0.5.3 // indirect
	github.com/x448/float16 v0.8.4 // indirect
	github.com/youmark/pkcs8 v0.0.0-20240726163527-a2c0da244d78 // indirect
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
<<<<<<< ours
	go.yaml.in/yaml/v2 v2.4.4 // indirect
	go.yaml.in/yaml/v3 v3.0.5 // indirect
	golang.org/x/sys v0.49.0 // indirect
	golang.org/x/term v0.47.0 // indirect
	golang.org/x/text v0.43.0 // indirect
	golang.org/x/time v0.15.0 // indirect
=======
=======
>>>>>>> theirs
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/sys v0.50.0 // indirect
	golang.org/x/text v0.44.0 // indirect
	golang.org/x/time v0.16.0 // indirect
<<<<<<< ours
>>>>>>> theirs
=======
>>>>>>> theirs
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/evanphx/json-patch.v4 v4.13.0 // indirect
	gopkg.in/inf.v0 v0.9.1 // indirect
	gopkg.in/ini.v1 v1.67.3 // indirect
<<<<<<< ours
<<<<<<< ours
	gopkg.in/yaml.v2 v2.4.0 // indirect
	k8s.io/klog/v2 v2.140.0 // indirect
	k8s.io/kube-openapi v0.0.0-20260721132016-d427ff9ee9ad // indirect
	sigs.k8s.io/json v0.0.0-20250730193827-2d320260d730 // indirect
	sigs.k8s.io/randfill v1.0.0 // indirect
	sigs.k8s.io/structured-merge-diff/v6 v6.4.2 // indirect
=======
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
=======
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
=======
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/text v0.45.0 // indirect
	golang.org/x/time v0.16.0 // indirect
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/ini.v1 v1.68.0 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
=======
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/text v0.45.0 // indirect
	golang.org/x/time v0.16.0 // indirect
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/ini.v1 v1.68.0 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
=======
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/text v0.45.0 // indirect
	golang.org/x/time v0.16.0 // indirect
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/ini.v1 v1.68.0 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
=======
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/text v0.45.0 // indirect
	golang.org/x/time v0.16.0 // indirect
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/ini.v1 v1.68.0 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
=======
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/text v0.45.0 // indirect
	golang.org/x/time v0.16.0 // indirect
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/ini.v1 v1.68.0 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
=======
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/text v0.45.0 // indirect
	golang.org/x/time v0.16.0 // indirect
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/ini.v1 v1.68.0 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
>>>>>>> theirs
)
